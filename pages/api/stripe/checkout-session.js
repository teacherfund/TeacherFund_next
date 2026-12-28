const { findOrCreateCustomer } = require('../../../lib/stripeHelpers')

const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY)

export default async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end()
  const data = req.body

  // Get or create customer
  const customer = await findOrCreateCustomer({
    name: `${data.firstName} ${data.lastName}`,
    email: data.email
  })

  const isTicketPurchase = data.isTicket || false
  let productName
  let recurring
  if (isTicketPurchase) {
    productName = `Teacher Fund Ticket (${data.quantity}) purchased: ${data.frequency}`
  } else {
    productName = `Teacher Fund Donation of $${data.amount / 100}`
    recurring = data.mode === 'subscription' ? {
      interval: 'month'
    } : undefined
  }

  // Create checkout session for the user
  try {
    // If the customer already has a recurring donation, remember it on the
    // session instead of cancelling it now. It is only cancelled once the
    // customer actually confirms payment (see cancel-previous-subscription),
    // so abandoning the payment form does not lose their old subscription.
    let previousSubscriptionId
    if (!isTicketPurchase && recurring) {
      const { data: subscriptions } = await stripe.subscriptions.list({
        customer: customer.id,
        status: 'active',
        limit: 1
      })

      if (subscriptions.length > 0) {
        // Ensure it is not the same subscription
        const { items: { data: [firstItem] } } = subscriptions[0]
        if (firstItem.price.unit_amount === data.amount) {
          return res.status(400).json({ error: 'You already have a recurring donation of the same amount' })
        }

        previousSubscriptionId = subscriptions[0].id
      }
    }

    // Create a new checkout session
    const session = await stripe.checkout.sessions.create({
      ...(previousSubscriptionId ? { metadata: { previous_subscription_id: previousSubscriptionId } } : {}),
      customer: customer.id,
      ui_mode: 'custom',
      payment_method_types: ['card', 'us_bank_account', 'link'],
      mode: data.mode, // 'payment' or 'subscription'
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: productName
            },
            recurring,
            unit_amount: data.amount
          },
          quantity: data.quantity || 1
        }
      ],
      return_url: isTicketPurchase ? `${process.env.DOMAIN}/ticket-success?session_id={CHECKOUT_SESSION_ID}` : `${process.env.DOMAIN}/success?session_id={CHECKOUT_SESSION_ID}`
    })

    res.json({ clientSecret: session.client_secret })
  } catch (error) {
    res.status(500).json({ error: `Failed to create checkout session: ${error.message}` })
  }
}
