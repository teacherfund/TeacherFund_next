const Stripe = require('stripe')
const stripe = Stripe(process.env.STRIPE_SECRET_KEY)

const findOrCreateCustomer = async ({ email, name, source, meta }) => {
  const { data } = await stripe.customers.list({ email })
  if (data.length) {
    const customer = data[0]
    if (customer && customer?.sources?.total_count > 0) {
      // if the customer already has a payment method, update it to be the one
      // just entered
      await stripe.customers.update(customer.id, { source })
    }
    return customer
  } else {
    return stripe.customers.create({
      email,
      name,
      metadata: meta,
      source
    })
  }
}

// The previous subscription to cancel for a completed checkout session, or
// null when there is nothing to cancel. Sessions that were abandoned before
// payment was confirmed never reach 'complete', so their previous
// subscription is left untouched.
const getSubscriptionIdToCancel = (session) => {
  if (!session || session.status !== 'complete') {
    return null
  }
  const previousSubscriptionId = session.metadata?.previous_subscription_id
  const newSubscriptionId = typeof session.subscription === 'string'
    ? session.subscription
    : session.subscription?.id
  if (!previousSubscriptionId || previousSubscriptionId === newSubscriptionId) {
    return null
  }
  return previousSubscriptionId
}

// Amount is in cents
const findOrCreatePlan = async ({ amount }) => {
  // Fetch all plans to see if we have one that matches the amount already
  const existingPlansRes = await stripe.plans.list()
  return existingPlansRes.data.find(p => p.amount === amount) || stripe.plans.create({
    amount: amount,
    interval: 'month',
    product: {
      name: `Teacher Fund user donation plan for $${amount / 100}`
    },
    currency: 'usd'
  })
}

const createDonation = async ({ customerId, planId }) => {
  await stripe.subscriptions.create({
    customer: customerId,
    items: [{ plan: planId }]
  })
}

module.exports = {
  findOrCreateCustomer,
  findOrCreatePlan,
  createDonation,
  getSubscriptionIdToCancel
}
