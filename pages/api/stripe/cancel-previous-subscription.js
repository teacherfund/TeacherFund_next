const { getSubscriptionIdToCancel } = require('../../../lib/stripeHelpers')

const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY)

export default async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end()
  const sessionId = req.body?.sessionId
  if (!sessionId) return res.status(400).json({ error: 'Missing sessionId' })

  try {
    // Only cancel once Stripe confirms this checkout session completed,
    // i.e. after the customer confirmed payment and the new subscription
    // was created. Abandoned sessions leave the previous subscription alone.
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    const subscriptionId = getSubscriptionIdToCancel(session)
    if (!subscriptionId) {
      return res.json({ cancelled: false })
    }

    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    if (!['active', 'past_due', 'trialing', 'incomplete'].includes(subscription.status)) {
      return res.json({ cancelled: false })
    }

    await stripe.subscriptions.cancel(subscriptionId)
    return res.json({ cancelled: true })
  } catch (error) {
    return res.status(500).json({ error: `Failed to cancel previous subscription: ${error.message}` })
  }
}
