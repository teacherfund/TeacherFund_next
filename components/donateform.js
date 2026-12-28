/* global fetch */
import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import DonationFrequency from './donationFrequency'
import { Input, InputGroup, Field } from '@chakra-ui/react'
import { Form, Formik } from 'formik'
import { validateCurrency, validateEmail, validateText } from '../utils/validation.util'
import { PaymentElement, CheckoutProvider, useCheckout } from '@stripe/react-stripe-js'
import { stripePromise } from '../lib/constants'
import { useAuth } from '../hooks/useAuth'
import ExistingDonationDialog from './existingDonationDialog'

const availableFrequencies = [
  {
    name: 'payment',
    text: 'One Time'
  },
  {
    name: 'subscription',
    text: 'Monthly'
  }
]

const validateForm = (values) => {
  const { firstName, lastName, email, amount } = values
  const errors = {}
  const firstNameError = validateText(firstName)
  if (firstNameError) {
    errors.firstName = firstNameError
  }
  const lastNameError = validateText(lastName)
  if (lastNameError) {
    errors.lastName = lastNameError
  }
  const emailError = validateEmail(email)
  if (emailError) {
    errors.email = emailError
  }
  const amountError = validateCurrency(amount)
  if (amountError) {
    errors.amount = amountError
  }
  return errors
}

const StripePaymentElement = ({ handleChange, update, onStripeChange }) => {
  const checkout = useCheckout()

  if (!checkout) {
    return <h2 className='tc tf-lato'>Loading payment options...</h2>
  }

  useEffect(() => update(checkout), [])

  return (
    <div className='bg-white bn ba pa3 mb2'>
      <PaymentElement
        options={{ layout: 'tabs' }}
        onChange={onStripeChange}
        handleChange={handleChange}
        name='cardNumber'
      />
    </div>
  )
}

export default function DonateForm () {
  const router = useRouter()
  const { user } = useAuth()
  const [statuses, setStatuses] = useState({
    redirectSuccess: false,
    error: '',
    isCheckoutSessionReady: false
  })
  const [checkoutSession, setCheckoutSession] = useState(null)
  const [checkout, setCheckout] = useState(null)
  const [showConfirmationDialog, setShowConfirmationDialog] = useState(false)
  const [pendingFormValues, setPendingFormValues] = useState(null)

  const getInitialFrequency = () => {
    if (!router.isReady) return 0
    const frequency = router.query.frequency
    return frequency === 'monthly' ? 1 : 0
  }

  const initialFormValues = {
    frequencyIdx: getInitialFrequency(),
    firstName: '',
    lastName: '',
    email: '',
    amount: ''
  }

  const setLocalState = (state) => {
    if (!state.error) state.error = ''
    setStatuses(prev => ({ ...prev, ...state }))
  }

  const handleStripeChange = () => {
    if (statuses.error) {
      setTimeout(() => setLocalState({ error: '' }), 300)
    }
  }

  const customOnFrequencyChange = (event, setFieldValue) => {
    const frequencyIdx = parseInt(event.target.value)

    // Update form state
    setFieldValue('frequencyIdx', frequencyIdx)

    // Update URL
    const frequencyParam = frequencyIdx === 1 ? 'monthly' : 'single'
    router.push({
      pathname: router.pathname,
      query: { ...router.query, frequency: frequencyParam }
    }, undefined, { shallow: true })
  }

  const customOnAmountChange = (event, setFieldValue) => {
    let inputValue = event.currentTarget.value

    // Handle empty field or remove leading zeros
    if (inputValue === '') {
      setFieldValue('amount', '')
      return
    }

    inputValue = inputValue.replace(/^0+/, '')

    // Parse as decimal integer, then validate
    const newAmount = parseInt(inputValue, 10)

    // Only proceed if it's a valid number >= 1
    if (isNaN(newAmount) || newAmount < 1) {
      return
    }

    setFieldValue('amount', newAmount)
    event.currentTarget.value = newAmount.toString()
  }

  const createStripeSession = async (formValues) => {
    try {
      const { frequencyIdx, firstName, lastName, email, amount } = formValues
      const response = await fetch('/api/stripe/checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          amount: amount * 100, // Convert to cents
          mode: availableFrequencies[frequencyIdx].name
        })
      })

      const responseData = await response.json()
      if (!response.ok) {
        throw new Error(responseData.error || 'Failed to create checkout session')
      }

      setLocalState({ isCheckoutSessionReady: true })
      setCheckoutSession(responseData)
    } catch (error) {
      setLocalState({ error: error.message || 'Failed to create checkout session' })
    }
  }

  const confirmCheckout = async () => {
    try {
      const result = await checkout.confirm({ redirect: 'if_required' })
      if (result.type === 'error' || result.error) {
        throw new Error(result.error?.message || 'Payment confirmation failed')
      }

      // Payment is confirmed and the new subscription now exists, so the
      // previous subscription (when updating a monthly donation) can safely
      // be cancelled. If this call fails, the success page retries it using
      // the session id below, which is also how redirect-based payment
      // methods are covered.
      const sessionId = result.session?.id || checkout.session?.()?.id
      if (sessionId) {
        await fetch('/api/stripe/cancel-previous-subscription', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId })
        }).catch(() => null)
      }

      // confirm() no longer redirects on-page payments, so send the donor to
      // the success page Stripe would have redirected them to.
      router.push(sessionId ? `/success?session_id=${sessionId}` : '/success')
    } catch (error) {
      setLocalState({ error: error.message })
    }
  }

  const handleFormSubmit = async (values, opts) => {
    // Check if user is trying to set up a monthly donation and already has one
    // Only show dialog if the amounts are different (server will handle same amount case)
    // Skip it once the checkout session exists, i.e. when this submit is the
    // "Confirm Payment" submit, otherwise the dialog would show again.
    if (!statuses.isCheckoutSessionReady && values.frequencyIdx === 1 && user?.donationAmount && user?.subscriptionId) {
      const currentAmount = user.donationAmount / 100
      const newAmount = parseFloat(values.amount)
      if (currentAmount !== newAmount) {
        setPendingFormValues(values)
        setShowConfirmationDialog(true)
        return
      }
    }

    // Proceed with normal submission
    if (statuses.isCheckoutSessionReady) {
      await confirmCheckout()
    } else {
      await createStripeSession(values)
    }
  }

  const handleConfirmUpdate = async () => {
    setShowConfirmationDialog(false)
    if (pendingFormValues) {
      await createStripeSession(pendingFormValues)
    }
  }

  const handleCancelUpdate = () => {
    setShowConfirmationDialog(false)
    setPendingFormValues(null)
  }

  return (
    <Formik
      initialValues={initialFormValues}
      validate={validateForm}
      enableReinitialize
      onSubmit={handleFormSubmit}
    >
      {({
        values,
        errors,
        touched,
        handleChange,
        handleBlur,
        handleSubmit,
        setFieldValue,
        isSubmitting
      }) => (
        <>
          <Form className='flex flex-column f4-m ph2' onSubmit={handleSubmit}>
            <DonationFrequency
              name='frequencyIdx'
              updateFrequency={(e) => customOnFrequencyChange(e, setFieldValue)}
              frequencyIdx={values.frequencyIdx}
              availableFrequencies={availableFrequencies}
            />
            <Field.Root
              className='form-control'
              invalid={errors.firstName && touched.firstName}
              disabled={isSubmitting || statuses.isCheckoutSessionReady}
            >
              <Input
                type='text'
                name='firstName'
                maxLength={64}
                placeholder='First name'
                value={values.firstName}
                onChange={handleChange}
                onBlur={handleBlur}
                fontFamily='inherit'
                bg='white'
                _placeholder={{ color: 'grey' }}
                aria-label='First Name' />
              <Field.ErrorText>{errors.firstName}</Field.ErrorText>
            </Field.Root>
            <Field.Root
              className='form-control'
              invalid={errors.lastName && touched.lastName}
              disabled={isSubmitting || statuses.isCheckoutSessionReady}
            >
              <Input
                type='text'
                name='lastName'
                maxLength={64}
                placeholder='Last name'
                value={values.lastName}
                onChange={handleChange}
                onBlur={handleBlur}
                fontFamily='inherit'
                bg='white'
                _placeholder={{ color: 'grey' }}
                aria-label='Last Name' />
              <Field.ErrorText>{errors.lastName}</Field.ErrorText>
            </Field.Root>
            <Field.Root
              className='form-control'
              invalid={errors.email && touched.email}
              disabled={isSubmitting || statuses.isCheckoutSessionReady}
            >
              <Input
                type='email'
                name='email'
                maxLength={320}
                placeholder='Email'
                value={values.email}
                onChange={handleChange}
                onBlur={handleBlur}
                fontFamily='inherit'
                bg='white'
                _placeholder={{ color: 'grey' }}
                aria-label='Email'
              />
              <Field.ErrorText>{errors.email}</Field.ErrorText>
            </Field.Root>
            <Field.Root
              className='form-control'
              invalid={errors.amount && touched.amount}
              disabled={isSubmitting || statuses.isCheckoutSessionReady}
            >
              <InputGroup startElement='$' endElement='USD'>
                <Input
                  style={{ paddingLeft: '2rem' }}
                  type='number'
                  name='amount'
                  placeholder='Amount'
                  maxLength={10}
                  value={values.amount}
                  onChange={(e) => customOnAmountChange(e, setFieldValue)}
                  onBlur={handleBlur}
                  onWheel={(e) => {
                    e.target.blur()
                  }}
                  onKeyDown={(e) => {
                  // Block minus key, plus key, and 'e' (scientific notation)
                    if (e.key === '-' || e.key === '+' || e.key === 'e' || e.key === 'E' || e.key === '.') {
                      e.preventDefault()
                    }
                  }}
                  min='1'
                  fontFamily='inherit'
                  bg='white'
                  _placeholder={{ color: 'grey' }}
                  aria-label='Amount' />
              </InputGroup>
              <Field.ErrorText>{errors.amount}</Field.ErrorText>
            </Field.Root>
            <div className='error tf-lato tc'>
              <p className='red' aria-live='assertive'>{statuses.error}</p>
            </div>
            {(statuses.isCheckoutSessionReady && checkoutSession) && (
              <CheckoutProvider stripe={stripePromise} options={{ fetchClientSecret: () => checkoutSession.clientSecret }}>
                <StripePaymentElement
                  handleChange={handleChange}
                  update={setCheckout}
                  onStripeChange={handleStripeChange}
                />
              </CheckoutProvider>
            )}
            <button
              type='submit'
              disabled={isSubmitting}
              className='white btn-donate tf-lato b tc pa3 mt3 mt3-m mh-auto br-pill pointer w-50'
            >
              {isSubmitting ? 'Processing...' : statuses.isCheckoutSessionReady ? 'Confirm Payment' : 'Continue'}
            </button>
          </Form>

          {/* Confirmation Dialog for Existing Monthly Donation */}
          <ExistingDonationDialog
            isOpen={showConfirmationDialog}
            onClose={() => setShowConfirmationDialog(false)}
            onConfirm={handleConfirmUpdate}
            onCancel={handleCancelUpdate}
            currentAmount={user?.donationAmount ? user.donationAmount / 100 : 0}
            newAmount={pendingFormValues?.amount || 0}
          />
        </>
      )}
    </Formik>
  )
}
