process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_dummy'

const test = require('ava')
const { getSubscriptionIdToCancel } = require('../lib/stripeHelpers')

const completedSession = {
  status: 'complete',
  metadata: { previous_subscription_id: 'sub_old' },
  subscription: 'sub_new'
}

test('returns previous subscription for a completed session', (t) => {
  t.is(getSubscriptionIdToCancel(completedSession), 'sub_old')
})

test('returns previous subscription when new subscription is an expanded object', (t) => {
  t.is(getSubscriptionIdToCancel({ ...completedSession, subscription: { id: 'sub_new' } }), 'sub_old')
})

test('does not cancel for sessions that were not completed', (t) => {
  t.is(getSubscriptionIdToCancel({ ...completedSession, status: 'open' }), null)
  t.is(getSubscriptionIdToCancel({ ...completedSession, status: 'expired' }), null)
})

test('does not cancel when there is no previous subscription', (t) => {
  t.is(getSubscriptionIdToCancel({ ...completedSession, metadata: {} }), null)
  t.is(getSubscriptionIdToCancel({ ...completedSession, metadata: null }), null)
})

test('does not cancel the subscription the session just created', (t) => {
  t.is(getSubscriptionIdToCancel({ ...completedSession, subscription: 'sub_old' }), null)
})

test('does not cancel for a missing session', (t) => {
  t.is(getSubscriptionIdToCancel(null), null)
  t.is(getSubscriptionIdToCancel(undefined), null)
})
