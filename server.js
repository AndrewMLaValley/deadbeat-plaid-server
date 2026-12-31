// server.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { Resend } = require('resend');
const Stripe = require('stripe');
const crypto = require('crypto');
const { plaidClient } = require('./plaidClient');
const app = express();

app.use((req, res, next) => {
  if (req.path !== "/subscription-access") {
    return next();
  }

  const startedAt = Date.now();
  const label = `[subscription-access] ${req.method}`;

  console.log(`${label} received`);

  res.once("finish", () => {
    console.log(
      `${label} responded ${res.statusCode} in ${Date.now() - startedAt} ms`
    );
  });

  next();
});

app.use(cors());

/*
  Stripe webhook must use the untouched raw request body.
  Keep this route above express.json().
*/
app.post(
  "/stripe-webhook",
  express.raw({
    type: "application/json"
  }),
  async (req, res) => {
    const stripe = getStripeClient();

    const webhookSecret =
      process.env.STRIPE_WEBHOOK_SECRET || "";

    const signature =
      req.headers["stripe-signature"];

    if (!stripe || !webhookSecret) {
      console.error(
        "Stripe webhook received before Stripe backend configuration."
      );

      return res.status(500).json({
        error: "Stripe webhook is not configured."
      });
    }

    if (!signature) {
      return res.status(400).json({
        error: "Missing Stripe webhook signature."
      });
    }

    let event;

    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        signature,
        webhookSecret
      );
    } catch (error) {
      console.error(
        "Stripe webhook signature verification failed:",
        error.message
      );

      return res.status(400).json({
        error: "Invalid Stripe webhook signature."
      });
    }

    try {
      if (
        event.type ===
        "checkout.session.completed"
      ) {
        const checkoutSession =
          event.data.object;

        if (
          checkoutSession.mode !==
          "subscription"
        ) {
          return res.json({
            received: true
          });
        }

        const subscriptionId =
          stripeSubscriptionId(
            checkoutSession.subscription
          );

        if (!subscriptionId) {
          throw new Error(
            "Checkout completion did not include a subscription ID."
          );
        }

        const subscription =
          await stripe.subscriptions.retrieve(
            subscriptionId
          );

const metadata = {
  ...(checkoutSession.metadata || {}),
  ...(subscription.metadata || {})
};

const trackerId = String(
  metadata.tracker_id || ""
).trim();

if (!trackerId) {
  console.warn(
    "Checkout subscription event skipped because tracker_id metadata is missing:",
    subscriptionId
  );

  return res.json({
    received: true
  });
}

await upsertBillingSubscription({
  userId: metadata.user_id || "",

  trackerId,

          customerId: stripeCustomerId(
            checkoutSession.customer ||
            subscription.customer
          ),

          subscriptionId,

          planKey:
            metadata.plan_key || "none",

          subscriptionStatus:
            subscription.status || "not_started",

          trialEndsAt:
            stripeUnixTimestampToIso(
              subscription.trial_end
            ),
          currentPeriodEndsAt:
            stripeUnixTimestampToIso(
              subscription.items?.data?.[0]
                ?.current_period_end ||
              subscription.current_period_end ||
              subscription.trial_end
            ),

          priceId:
            subscription.items?.data?.[0]
              ?.price?.id || "",

          checkoutSessionId:
            checkoutSession.id || ""
        });
await syncTrackerMemberSeats(
  trackerId
);

        console.log(
          "Checkout subscription recorded:",
          subscriptionId
        );
      }

      if (
        event.type ===
          "customer.subscription.created" ||
        event.type ===
          "customer.subscription.updated" ||
        event.type ===
          "customer.subscription.deleted"
      ) {
        const subscription =
          event.data.object;

  const metadata =
  subscription.metadata || {};

const trackerId = String(
  metadata.tracker_id || ""
).trim();

if (!trackerId) {
  console.warn(
    "Subscription event skipped because tracker_id metadata is missing:",
    subscription.id
  );

  return res.json({
    received: true
  });
}

await upsertBillingSubscription({
  userId: metadata.user_id || "",

  trackerId,

          customerId: stripeCustomerId(
            subscription.customer
          ),

          subscriptionId:
            subscription.id || "",

          planKey:
            metadata.plan_key || "none",

          subscriptionStatus:
            subscription.status || "not_started",

          trialEndsAt:
            stripeUnixTimestampToIso(
              subscription.trial_end
            ),

          currentPeriodEndsAt:
            stripeUnixTimestampToIso(
              subscription.items?.data?.[0]
                ?.current_period_end ||
              subscription.current_period_end ||
              subscription.trial_end
            ),

              priceId:
            subscription.items?.data?.[0]
              ?.price?.id || ""
        });
await syncTrackerMemberSeats(
  trackerId
);

        console.log(
          "Subscription status recorded:",
          subscription.id,
          subscription.status
        );
      }

      return res.json({
        received: true
      });

    } catch (error) {
      console.error(
        "Stripe webhook processing error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to process Stripe webhook event."
      });
    }
  }
);
app.use(express.json());

// Connect to Supabase Postgres via DATABASE_URL
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});
const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
const resend = resendApiKey ? new Resend(resendApiKey) : null;

if (!resend) {
  console.warn("RESEND_API_KEY is missing; email features are disabled.");
}

let stripeClient = null;

function getStripeClient() {
  const secretKey =
    process.env.STRIPE_SECRET_KEY || "";

  if (!secretKey) {
    return null;
  }

  if (!stripeClient) {
    stripeClient = new Stripe(secretKey);
  }

  return stripeClient;
}

const PLAID_TOKEN_ENCRYPTION_PREFIX =
  "enc:v1:";
function stripeUnixTimestampToIso(value) {
  const timestamp = Number(value || 0);

  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  return new Date(
    timestamp * 1000
  ).toISOString();
}

function billingPlanKey(value) {
  return [
    "monthly",
    "annual"
  ].includes(value)
    ? value
    : "none";
}

function billingSubscriptionStatus(value) {
  return [
    "trialing",
    "active",
    "past_due",
    "canceled",
    "unpaid"
  ].includes(value)
    ? value
    : "not_started";
}
function stripeCustomerId(value) {
  if (typeof value === "string") {
    return value;
  }

  return String(value?.id || "");
}

function stripeSubscriptionId(value) {
  if (typeof value === "string") {
    return value;
  }

  return String(value?.id || "");
}

async function upsertBillingSubscription({
  trackerId,
  userId = "",
  customerId = "",
  subscriptionId = "",
  planKey = "none",
  subscriptionStatus = "not_started",
  trialEndsAt = null,
  currentPeriodEndsAt = null,
  priceId = "",
  checkoutSessionId = ""
}) {
  if (!trackerId) {
    throw new Error(
      "A billing event did not include a tracker ID."
    );
  }

  /*
    Derive the authoritative billing owner from the tracker. Stripe
    metadata is validated when supplied, but never overrides the
    database relationship.
  */
  const { rows: trackerRows } = await pool.query(
    `
    select owner_id
    from public.trackers
    where id = $1
    limit 1
    `,
    [trackerId]
  );

  const tracker = trackerRows[0];

  if (!tracker) {
    throw new Error(
      "A billing event referenced a tracker that no longer exists."
    );
  }

  if (
    userId &&
    userId !== tracker.owner_id
  ) {
    throw new Error(
      "Billing metadata user ID does not match the tracker owner."
    );
  }

  await pool.query(
    `
    insert into public.billing_subscriptions as billing (
      tracker_id,
      user_id,
      stripe_customer_id,
      stripe_subscription_id,
      stripe_price_id,
      stripe_checkout_session_id,
      plan_key,
      subscription_status,
      trial_ends_at,
      current_period_ends_at,
      military_discount_applied,
      updated_at
    )
    values (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      false, now()
    )
    on conflict (tracker_id)
    do update set
      user_id =
        excluded.user_id,
      stripe_customer_id =
        excluded.stripe_customer_id,
      stripe_subscription_id =
        excluded.stripe_subscription_id,
      stripe_price_id =
        excluded.stripe_price_id,
      stripe_checkout_session_id =
        coalesce(
          excluded.stripe_checkout_session_id,
          billing.stripe_checkout_session_id
        ),
      plan_key =
        excluded.plan_key,
      subscription_status =
        excluded.subscription_status,
      trial_ends_at =
        excluded.trial_ends_at,
      current_period_ends_at =
        excluded.current_period_ends_at,
      updated_at = now()
    `,
    [
      trackerId,
      tracker.owner_id,
      customerId || null,
      subscriptionId || null,
      priceId || null,
      checkoutSessionId || null,
      billingPlanKey(planKey),
      billingSubscriptionStatus(
        subscriptionStatus
      ),
      trialEndsAt,
      currentPeriodEndsAt
    ]
  );
}
function getPlaidTokenEncryptionKey() {
  const secret =
    process.env.PLAID_TOKEN_ENCRYPTION_KEY || "";

  if (secret.length < 32) {
    throw new Error(
      "PLAID_TOKEN_ENCRYPTION_KEY is missing or too short."
    );
  }

  return crypto
    .createHash("sha256")
    .update(secret, "utf8")
    .digest();
}

function encryptPlaidAccessToken(accessToken) {
  const token = String(accessToken || "");

  if (!token) {
    throw new Error(
      "Cannot encrypt an empty Plaid access token."
    );
  }

  if (token.startsWith(
    PLAID_TOKEN_ENCRYPTION_PREFIX
  )) {
    return token;
  }

  const key = getPlaidTokenEncryptionKey();

  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    key,
    iv
  );

  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return [
    PLAID_TOKEN_ENCRYPTION_PREFIX.slice(0, -1),
    iv.toString("base64url"),
    authTag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(":");
}

function decryptPlaidAccessToken(storedToken) {
  const token = String(storedToken || "");

  if (!token) {
    throw new Error(
      "Plaid access token is missing."
    );
  }

  /*
    Temporary backward compatibility:
    existing tokens remain usable until the protected
    migration encrypts them.
  */
  if (!token.startsWith(
    PLAID_TOKEN_ENCRYPTION_PREFIX
  )) {
    return token;
  }

  const parts = token.split(":");

  if (parts.length !== 5) {
    throw new Error(
      "Stored Plaid access token format is invalid."
    );
  }

  const key = getPlaidTokenEncryptionKey();

  const iv = Buffer.from(
    parts[2],
    "base64url"
  );

  const authTag = Buffer.from(
    parts[3],
    "base64url"
  );

  const ciphertext = Buffer.from(
    parts[4],
    "base64url"
  );

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    iv
  );

  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return plaintext.toString("utf8");
}
async function requireVerifiedUser(
  req,
  res,
  next
) {
  try {
    const authHeader =
      req.headers.authorization || "";

    const accessToken = authHeader
      .replace(/^Bearer\s+/i, "")
      .trim();

    if (!accessToken) {
      return res.status(401).json({
        error: "Missing authorization token."
      });
    }

    if (
      !process.env.SUPABASE_URL ||
      !process.env.SUPABASE_PUBLISHABLE_KEY
    ) {
      return res.status(500).json({
        error:
          "Supabase authentication is not configured on the backend."
      });
    }

    const userResponse = await fetch(
      `${process.env.SUPABASE_URL}/auth/v1/user`,
      {
        method: "GET",
        headers: {
          apikey:
            process.env.SUPABASE_PUBLISHABLE_KEY,

          Authorization:
            `Bearer ${accessToken}`
        }
      }
    );

    if (!userResponse.ok) {
      return res.status(401).json({
        error:
          "Invalid or expired authorization token."
      });
    }

    const user = await userResponse.json();

    const email = String(
      user?.email || ""
    )
      .trim()
      .toLowerCase();

    if (!user?.id || !email) {
      return res.status(401).json({
        error:
          "Authenticated user information was not returned."
      });
    }

    req.authenticatedUserId = user.id;
    req.authenticatedUserEmail = email;

    next();

  } catch (error) {
    console.error(
      "Authenticated-user middleware error:",
      error
    );

    return res.status(500).json({
      error:
        "Unable to verify user authentication."
    });
  }
}

/*
  Generates a secure Supabase account-setup link without sending an
  email. The link is delivered through the existing Resend service.
*/
async function generateSupabaseInviteActionLink({
  recipientEmail,
  redirectTo,
  trackerName
}) {
  const supabaseUrl = String(
    process.env.SUPABASE_URL || ""
  )
    .trim()
    .replace(/\/+$/, "");

  const serviceRoleKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || ""
  ).trim();

  if (
    !/^https:\/\//i.test(supabaseUrl) ||
    !serviceRoleKey
  ) {
    throw new Error(
      "Supabase account-link generation is not configured."
    );
  }

  const response = await fetch(
    `${supabaseUrl}/auth/v1/admin/generate_link`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "apikey": serviceRoleKey,
        "Authorization":
          `Bearer ${serviceRoleKey}`
      },

      body: JSON.stringify({
        type: "invite",
        email: recipientEmail,
        redirect_to: redirectTo,

        data: {
          invited_tracker_name: trackerName
        }
      })
    }
  );

  const responseText =
    await response.text();

  let result = {};

  try {
    result = responseText
      ? JSON.parse(responseText)
      : {};
  } catch (error) {
    result = {
      error: responseText
    };
  }

  if (!response.ok) {
    throw new Error(
      result.msg ||
      result.error_description ||
      result.error ||
      "Supabase could not generate the account-setup link."
    );
  }

  const actionLink = String(
    result?.properties?.action_link ||
    result?.action_link ||
    ""
  ).trim();

  if (!/^https:\/\//i.test(actionLink)) {
    throw new Error(
      "Supabase did not return a valid account-setup link."
    );
  }

  return {
    actionLink,

    /*
      Returned so the account can be cleaned up if Resend fails
      before the recipient receives the setup link.
    */
    userId: String(
      result?.user?.id || ""
    ).trim()
  };
}

/*
  Removes a newly generated, unemailed Auth user if the Resend
  delivery attempt fails. This is never called for an existing user.
*/
async function deleteGeneratedSupabaseUser(userId) {
  const normalizedUserId = String(
    userId || ""
  ).trim();

  if (!normalizedUserId) {
    return;
  }

  const supabaseUrl = String(
    process.env.SUPABASE_URL || ""
  )
    .trim()
    .replace(/\/+$/, "");

  const serviceRoleKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || ""
  ).trim();

  if (
    !/^https:\/\//i.test(supabaseUrl) ||
    !serviceRoleKey
  ) {
    throw new Error(
      "Supabase Admin cleanup is not configured."
    );
  }

  const response = await fetch(
    `${supabaseUrl}/auth/v1/admin/users/${
      encodeURIComponent(normalizedUserId)
    }`,
    {
      method: "DELETE",

      headers: {
        "apikey": serviceRoleKey,
        "Authorization":
          `Bearer ${serviceRoleKey}`
      }
    }
  );

  /*
    A missing user is already safely cleaned up.
  */
  if (response.status === 404) {
    return;
  }

  if (!response.ok) {
    const responseText =
      await response.text();

    throw new Error(
      responseText ||
      "Supabase could not remove the unemailed invited user."
    );
  }
}
async function requireVerifiedTrackerMember(
  req,
  res,
  next
) {
  try {
    const authHeader =
      req.headers.authorization || "";

    const accessToken = authHeader
      .replace(/^Bearer\s+/i, "")
      .trim();

    if (!accessToken) {
      return res.status(401).json({
        error: "Missing authorization token",
      });
    }

    const trackerId =
      req.body?.tracker_id ||
      req.query?.tracker_id ||
      "";

    if (!trackerId) {
      return res.status(400).json({
        error: "tracker_id is required",
      });
    }

    if (
      !process.env.SUPABASE_URL ||
      !process.env.SUPABASE_PUBLISHABLE_KEY
    ) {
      return res.status(500).json({
        error:
          "Supabase authentication is not configured " +
          "on the backend.",
      });
    }

    const userResponse = await fetch(
      `${process.env.SUPABASE_URL}/auth/v1/user`,
      {
        method: "GET",
        headers: {
          "apikey":
            process.env.SUPABASE_PUBLISHABLE_KEY,
          "Authorization":
            `Bearer ${accessToken}`,
        },
      }
    );

    if (!userResponse.ok) {
      return res.status(401).json({
        error: "Invalid or expired authorization token",
      });
    }

    const user = await userResponse.json();

    if (!user?.id) {
      return res.status(401).json({
        error:
          "Authenticated user information was not returned.",
      });
    }

    const membershipResult = await pool.query(
      `
      select 1
      from public.tracker_members
      where tracker_id = $1
        and user_id = $2
      limit 1
      `,
      [
        trackerId,
        user.id,
      ]
    );

    if (!membershipResult.rows.length) {
      return res.status(403).json({
        error:
          "You do not have access to this tracker.",
      });
    }

    req.authenticatedUserId = user.id;
    req.authenticatedTrackerId = trackerId;

    next();

  } catch (error) {
    console.error(
      "Tracker authorization middleware error:",
      error
    );

    return res.status(500).json({
      error:
        "Unable to verify tracker authorization.",
    });
  }
}

function stripePlanConfig(planKey) {
  const plans = {
    monthly: {
      priceId:
        process.env.STRIPE_MONTHLY_PRICE_ID || ""
    },

    annual: {
      priceId:
        process.env.STRIPE_ANNUAL_PRICE_ID || ""
    }
  };

  return plans[planKey] || null;
}
async function authorizedTrackerOwner(req) {
  const { rows } = await pool.query(
    `
    select
      id,
      owner_id
    from public.trackers
    where id = $1
    limit 1
    `,
    [req.authenticatedTrackerId]
  );

  return rows[0] || null;
}
function sharedMemberPriceIdForPlan(planKey) {
  const priceIdByPlan = {
    monthly:
      process.env.STRIPE_SHARED_MEMBER_MONTHLY_PRICE_ID || "",

    annual:
      process.env.STRIPE_SHARED_MEMBER_ANNUAL_PRICE_ID || ""
  };

  return String(
    priceIdByPlan[planKey] || ""
  ).trim();
}

async function countTrackerAdditionalSeats(trackerId) {
  const { rows } = await pool.query(
    `
    select count(*)::int as additional_seat_count
    from public.tracker_members as member

    join public.trackers as tracker
      on tracker.id = member.tracker_id

    where member.tracker_id = $1
      and member.user_id <> tracker.owner_id
    `,
    [trackerId]
  );

  return Number(
    rows[0]?.additional_seat_count || 0
  );
}

async function recordTrackerMemberBillingSync({
  trackerId,
  desiredSeatQuantity,
  syncedSeatQuantity,
  syncStatus,
  lastError = null
}) {
  await pool.query(
    `
    insert into public.tracker_member_billing_sync (
      tracker_id,
      desired_seat_quantity,
      synced_seat_quantity,
      sync_status,
      last_error,
      last_synced_at,
      updated_at
    )
    values (
      $1, $2, $3, $4, $5,
      case
        when $4 = 'synced' then now()
        else null
      end,
      now()
    )
    on conflict (tracker_id)
    do update set
      desired_seat_quantity =
        excluded.desired_seat_quantity,
      synced_seat_quantity =
        excluded.synced_seat_quantity,
      sync_status =
        excluded.sync_status,
      last_error =
        excluded.last_error,
      last_synced_at =
        case
          when excluded.sync_status = 'synced'
          then now()
          else public.tracker_member_billing_sync.last_synced_at
        end,
      updated_at = now()
    `,
    [
      trackerId,
      desiredSeatQuantity,
      syncedSeatQuantity,
      syncStatus,
      lastError
    ]
  );
}

async function withTrackerMemberBillingLock(
  trackerId,
  action
) {
  const client = await pool.connect();
  let lockHeld = false;

  try {
    /*
      Serializes Stripe seat changes for one tracker. This prevents
      simultaneous invitation acceptances from creating duplicate
      Stripe subscription items or incorrect quantities.
    */
    await client.query(
      `
      select pg_advisory_lock(
        hashtextextended($1, 0)
      )
      `,
      [trackerId]
    );

    lockHeld = true;

    return await action();

  } finally {
    if (lockHeld) {
      try {
        await client.query(
          `
          select pg_advisory_unlock(
            hashtextextended($1, 0)
          )
          `,
          [trackerId]
        );
      } catch (unlockError) {
        console.error(
          "Tracker member billing lock release error:",
          unlockError
        );
      }
    }

    client.release();
  }
}

async function syncTrackerMemberSeats(trackerId) {
  return withTrackerMemberBillingLock(
    trackerId,
    async () => {
      let desiredSeatQuantity = 0;
      let observedSeatQuantity = 0;

      try {
        desiredSeatQuantity =
          await countTrackerAdditionalSeats(
            trackerId
          );

        const { rows: billingRows } =
          await pool.query(
            `
            select
              tracker_id,
              stripe_subscription_id,
              plan_key,
              subscription_status

            from public.billing_subscriptions

            where tracker_id = $1
            limit 1
            `,
            [trackerId]
          );

        const billing = billingRows[0];

        /*
          A tracker can have members before its owner completes
          Checkout. Keep the desired quantity for later reconciliation,
          but do not attempt a Stripe update without a subscription.
        */
        if (!billing?.stripe_subscription_id) {
          await recordTrackerMemberBillingSync({
            trackerId,
            desiredSeatQuantity,
            syncedSeatQuantity: 0,
            syncStatus: "pending",
            lastError:
              "No Stripe subscription exists for this tracker yet."
          });

          return {
            ok: true,
            status: "pending",
            desired_seat_quantity:
              desiredSeatQuantity,
            synced_seat_quantity: 0
          };
        }

        if (
          ![
            "trialing",
            "active"
          ].includes(billing.subscription_status)
        ) {
          await recordTrackerMemberBillingSync({
            trackerId,
            desiredSeatQuantity,
            syncedSeatQuantity: 0,
            syncStatus: "pending",
            lastError:
              "The tracker subscription is not active or trialing."
          });

          return {
            ok: true,
            status: "pending",
            desired_seat_quantity:
              desiredSeatQuantity,
            synced_seat_quantity: 0
          };
        }

        const sharedMemberPriceId =
          sharedMemberPriceIdForPlan(
            billing.plan_key
          );

        if (!sharedMemberPriceId) {
          throw new Error(
            `Missing shared-member Stripe Price ID for ${billing.plan_key} billing.`
          );
        }

        const stripe = getStripeClient();

        if (!stripe) {
          throw new Error(
            "Stripe is not configured on the backend."
          );
        }

        const subscription =
          await stripe.subscriptions.retrieve(
            billing.stripe_subscription_id
          );

        const matchingItems =
          (subscription.items?.data || []).filter(
            item =>
              item.price?.id ===
              sharedMemberPriceId
          );

        if (matchingItems.length > 1) {
          throw new Error(
            "More than one shared-member subscription item exists for this tracker."
          );
        }

        const existingSeatItem =
          matchingItems[0] || null;

        observedSeatQuantity = Number(
          existingSeatItem?.quantity || 0
        );

        /*
          No existing seat item and no additional members means the
          Stripe subscription already matches the tracker.
        */
        if (
          !existingSeatItem &&
          desiredSeatQuantity === 0
        ) {
          await recordTrackerMemberBillingSync({
            trackerId,
            desiredSeatQuantity,
            syncedSeatQuantity: 0,
            syncStatus: "synced"
          });

          return {
            ok: true,
            status: "synced",
            desired_seat_quantity: 0,
            synced_seat_quantity: 0
          };
        }

        /*
          Stripe's always_invoice proration behavior creates an
          immediate prorated invoice when the quantity is added,
          changed, or removed.
        */
        if (!existingSeatItem) {
          await stripe.subscriptionItems.create({
            subscription:
              billing.stripe_subscription_id,

            price: sharedMemberPriceId,

            quantity: desiredSeatQuantity,

            proration_behavior: "always_invoice"
          });

        } else if (desiredSeatQuantity === 0) {
          await stripe.subscriptionItems.del(
            existingSeatItem.id,
            {
              proration_behavior: "always_invoice"
            }
          );

        } else if (
          observedSeatQuantity !==
          desiredSeatQuantity
        ) {
          await stripe.subscriptionItems.update(
            existingSeatItem.id,
            {
              quantity: desiredSeatQuantity,

              proration_behavior:
                "always_invoice"
            }
          );
        }

        await recordTrackerMemberBillingSync({
          trackerId,
          desiredSeatQuantity,
          syncedSeatQuantity:
            desiredSeatQuantity,
          syncStatus: "synced"
        });

        return {
          ok: true,
          status: "synced",
          desired_seat_quantity:
            desiredSeatQuantity,
          synced_seat_quantity:
            desiredSeatQuantity
        };

      } catch (error) {
        const errorMessage = String(
          error?.message || error
        ).slice(0, 2000);

        console.error(
          "Tracker shared-member billing sync failed:",
          {
            tracker_id: trackerId,
            desired_seat_quantity:
              desiredSeatQuantity,
            error: errorMessage
          }
        );

        try {
          await recordTrackerMemberBillingSync({
            trackerId,
            desiredSeatQuantity,
            syncedSeatQuantity:
              observedSeatQuantity,
            syncStatus: "failed",
            lastError: errorMessage
          });
        } catch (recordError) {
          console.error(
            "Tracker shared-member billing failure could not be recorded:",
            recordError
          );
        }

        /*
          Membership changes remain recorded. The sync table exposes
          the failed reconciliation state for retry and owner support.
        */
        return {
          ok: false,
          status: "failed",
          desired_seat_quantity:
            desiredSeatQuantity,
          synced_seat_quantity:
            observedSeatQuantity,
          error: errorMessage
        };
      }
    }
  );
}
app.post(
  "/create-subscription-checkout",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const tracker =
        await authorizedTrackerOwner(req);

      if (!tracker) {
        return res.status(404).json({
          error: "Tracker not found."
        });
      }

      if (
        tracker.owner_id !==
        req.authenticatedUserId
      ) {
        return res.status(403).json({
          error:
            "Only the tracker owner can manage this tracker's billing."
        });
      }

      const stripe = getStripeClient();

      if (!stripe) {
        return res.status(503).json({
          error:
            "Stripe billing is not configured on the backend."
        });
      }

      const {
        plan_key
      } = req.body;

      /*
        Use the tracker ID already verified by the membership
        middleware. Do not reuse a browser-provided tracker ID.
      */
      const trackerId =
        req.authenticatedTrackerId;

      const plan = stripePlanConfig(plan_key);

      if (!plan?.priceId) {
        return res.status(400).json({
          error:
            "Choose a valid monthly or annual subscription plan."
        });
      }

      const appBaseUrl = String(
        process.env.APP_BASE_URL || ""
      )
        .trim()
        .replace(/\/+$/, "");

      if (!/^https:\/\//i.test(appBaseUrl)) {
        return res.status(500).json({
          error:
            "The application return URL is not configured."
        });
      }

      /*
        A subscription is owned by the tracker owner. Since this
        route already requires the caller to be the owner, this is
        also the account that starts Checkout.
      */
      const { rows: existingSubscriptions } =
        await pool.query(
          `
    select subscription_status
from public.billing_subscriptions
where tracker_id = $1
limit 1
          `,
        [trackerId]
        );

      const existingStatus =
        existingSubscriptions[0]?.subscription_status;

      if (
        [
          "trialing",
          "active",
          "past_due"
        ].includes(existingStatus)
      ) {
        return res.status(409).json({
          error:
            "An active subscription already exists for this tracker."
        });
      }
const additionalSeatQuantity =
  await countTrackerAdditionalSeats(
    trackerId
  );

const lineItems = [
  {
    price: plan.priceId,
    quantity: 1
  }
];

if (additionalSeatQuantity > 0) {
  const sharedMemberPriceId =
    sharedMemberPriceIdForPlan(
      plan_key
    );

  if (!sharedMemberPriceId) {
    return res.status(500).json({
      error:
        "Shared-member billing is not configured for this plan."
    });
  }

  lineItems.push({
    price: sharedMemberPriceId,
    quantity: additionalSeatQuantity
  });
}
      const checkoutSession =
        await stripe.checkout.sessions.create({
          mode: "subscription",
line_items: lineItems,

          allow_promotion_codes: true,

          payment_method_collection: "always",

          subscription_data: {
            trial_period_days: 7,

            metadata: {
              user_id:
                tracker.owner_id,

              tracker_id:
                trackerId,

              plan_key:
                plan_key
            }
          },

          metadata: {
            user_id:
              tracker.owner_id,

            tracker_id:
              trackerId,

            plan_key:
              plan_key
          },

          success_url:
            `${appBaseUrl}/?checkout=success&session_id=` +
            `{CHECKOUT_SESSION_ID}`,

          cancel_url:
            `${appBaseUrl}/?checkout=canceled`
        });

      return res.json({
        checkout_url: checkoutSession.url
      });

    } catch (error) {
      console.error(
        "Create Stripe Checkout session error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to start secure subscription checkout."
      });
    }
  }
);
  app.get(
  "/subscription-access",
  requireVerifiedTrackerMember,
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    try {
      /*
        The requesting user must already be a verified tracker
        member. Billing access is then evaluated using the owner
        of the requested tracker, not the requesting member.
      */
      const { rows } = await pool.query(
        `
        select
          tracker.id as tracker_id,
          tracker.owner_id,

          profile.billing_grandfathered,

          billing.subscription_status,
          billing.access_override,
          billing.access_override_reason,
          billing.plan_key,
          billing.trial_ends_at,
          billing.current_period_ends_at

        from public.trackers as tracker

        join public.profiles as profile
          on profile.id = tracker.owner_id

      left join public.billing_subscriptions as billing
  on billing.tracker_id = tracker.id

        where tracker.id = $1
        limit 1
        `,
        [req.authenticatedTrackerId]
      );

      const account = rows[0];

      if (!account) {
        return res.status(404).json({
          error:
            "Tracker billing access information was not found."
        });
      }

      const subscriptionStatus =
        account.subscription_status ||
        "not_started";

      const hasCompedAccess =
        account.access_override === true;

      const isGrandfathered =
        account.billing_grandfathered === true;

      const hasValidSubscription =
        [
          "trialing",
          "active"
        ].includes(subscriptionStatus);

      const allowed =
        hasCompedAccess ||
        isGrandfathered ||
        hasValidSubscription;

      const accessReason =
        hasCompedAccess
          ? "comped_access"
          : isGrandfathered
            ? "grandfathered_access"
            : hasValidSubscription
              ? "subscription_access"
              : "billing_required";

      return res.json({
        allowed,
        access_reason: accessReason,

        subscription_status:
          subscriptionStatus,

        plan_key:
          account.plan_key || "none",

        trial_ends_at:
          account.trial_ends_at || null,

        current_period_ends_at:
          account.current_period_ends_at || null,

        /*
          These are presentation hints only. The backend remains
          authoritative for checkout and portal authorization.
        */
        is_tracker_owner:
          account.owner_id ===
          req.authenticatedUserId,

        can_manage_billing:
          account.owner_id ===
          req.authenticatedUserId
      });

    } catch (error) {
      console.error(
        "Subscription-access route error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to evaluate subscription access."
      });
    }
  }
);
app.post(
  "/create-billing-portal",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const tracker =
        await authorizedTrackerOwner(req);

      if (!tracker) {
        return res.status(404).json({
          error: "Tracker not found."
        });
      }

      if (
        tracker.owner_id !==
        req.authenticatedUserId
      ) {
        return res.status(403).json({
          error:
            "Only the tracker owner can manage this tracker's billing."
        });
      }

      const stripe = getStripeClient();

      if (!stripe) {
        return res.status(503).json({
          error:
            "Billing is not configured on the backend."
        });
      }

      const appBaseUrl = String(
        process.env.APP_BASE_URL || ""
      )
        .trim()
        .replace(/\/+$/, "");

      if (!/^https:\/\//i.test(appBaseUrl)) {
        return res.status(500).json({
          error:
            "The application return URL is not configured."
        });
      }

      const { rows } = await pool.query(
        `
        select
          stripe_customer_id,
          subscription_status,
          access_override
from public.billing_subscriptions

where tracker_id = $1
limit 1
        `,
      [req.authenticatedTrackerId]
      );

      const billing = rows[0];

      if (!billing?.stripe_customer_id) {
        return res.status(400).json({
          error:
            "No billing customer record exists for this tracker."
        });
      }

      const portalSession =
        await stripe.billingPortal.sessions.create({
          customer:
            billing.stripe_customer_id,

          return_url:
            `${appBaseUrl}/?billing=return`
        });

      return res.json({
        portal_url: portalSession.url
      });

    } catch (error) {
      console.error(
        "Create billing portal error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to open billing management."
      });
    }
  }
);
/*
  OWNER-ONLY SHARED-MEMBER BILLING RETRY

  Used when tracker_member_billing_sync shows a failed or pending
  reconciliation. The server recalculates the actual accepted
  non-owner member count and synchronizes Stripe to that quantity.
*/
app.post(
  "/sync-tracker-member-billing",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const tracker =
        await authorizedTrackerOwner(req);

      if (!tracker) {
        return res.status(404).json({
          error: "Tracker not found."
        });
      }

      if (
        tracker.owner_id !==
        req.authenticatedUserId
      ) {
        return res.status(403).json({
          error:
            "Only the tracker owner can synchronize shared-member billing."
        });
      }

      const billingSync =
        await syncTrackerMemberSeats(
          req.authenticatedTrackerId
        );

      /*
        Membership remains unchanged even if Stripe synchronization
        fails. The response tells the caller to inspect the recorded
        tracker_member_billing_sync failure state.
      */
      if (!billingSync.ok) {
        return res.status(502).json({
          error:
            "Shared-member billing could not be synchronized.",
          billing_sync: billingSync
        });
      }

      return res.json({
        success: true,
        billing_sync: billingSync
      });

    } catch (error) {
      console.error(
        "sync-tracker-member-billing error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to synchronize shared-member billing."
      });
    }
  }
);
// Health check
app.get('/', (req, res) => {
  res.json({ ok: true });
});

// Simple ping route to confirm frontend can reach backend
app.get('/ping', (req, res) => {
  console.log('PING endpoint hit');
  res.json({ ok: true, message: 'Backend reachable' });
});
/*
  DWOLLA SANDBOX CONNECTION TEST

  This endpoint confirms that the backend can authenticate with the
  Dwolla Sandbox API. It is protected by a separate test-only secret.

  It does not create Customers, Funding Sources, transfers, webhooks,
  or any persistent Deadbeat Tracker records.
*/
app.post(
  "/test-dwolla-sandbox-connection",
  async (req, res) => {
    const receivedTestSecret = String(
      req.headers["x-dwolla-sandbox-test-secret"] ||
      ""
    );

    const configuredTestSecret = String(
      process.env.DWOLLA_SANDBOX_TEST_SECRET || ""
    );

    if (
      !receivedTestSecret ||
      !configuredTestSecret ||
      receivedTestSecret !== configuredTestSecret
    ) {
      return res.status(401).json({
        error:
          "Unauthorized Dwolla Sandbox test request."
      });
    }

    const environment = String(
      process.env.DWOLLA_ENVIRONMENT || ""
    )
      .trim()
      .toLowerCase();

    const clientId = String(
      process.env.DWOLLA_CLIENT_ID || ""
    ).trim();

    const clientSecret = String(
      process.env.DWOLLA_CLIENT_SECRET || ""
    ).trim();

    /*
      This test must never run against Dwolla production.
    */
    if (environment !== "sandbox") {
      return res.status(400).json({
        error:
          "Dwolla Sandbox testing requires DWOLLA_ENVIRONMENT=sandbox."
      });
    }

    if (!clientId || !clientSecret) {
      return res.status(503).json({
        error:
          "Dwolla Sandbox credentials are not configured."
      });
    }

    try {
      const basicAuthorization = Buffer.from(
        `${clientId}:${clientSecret}`,
        "utf8"
      ).toString("base64");

      const tokenResponse = await fetch(
        "https://api-sandbox.dwolla.com/token",
        {
          method: "POST",

          headers: {
            Authorization:
              `Basic ${basicAuthorization}`,

            "Content-Type":
              "application/x-www-form-urlencoded"
          },

          body: "grant_type=client_credentials"
        }
      );

      const tokenBody =
        await tokenResponse.json().catch(
          () => ({})
        );

      if (
        !tokenResponse.ok ||
        !tokenBody.access_token
      ) {
        console.error(
          "Dwolla Sandbox token request failed:",
          {
            status: tokenResponse.status
          }
        );

        return res.status(502).json({
          error:
            "Dwolla Sandbox did not accept the configured application credentials."
        });
      }

      const rootResponse = await fetch(
        "https://api-sandbox.dwolla.com/",
        {
          method: "GET",

          headers: {
            Authorization:
              `Bearer ${tokenBody.access_token}`,

            Accept:
              "application/vnd.dwolla.v1.hal+json"
          }
        }
      );

      if (!rootResponse.ok) {
        console.error(
          "Dwolla Sandbox API connection test failed:",
          {
            status: rootResponse.status
          }
        );

        return res.status(502).json({
          error:
            "Dwolla Sandbox credentials were accepted, but the Sandbox API could not be reached."
        });
      }

      console.log(
        "Dwolla Sandbox connection test succeeded."
      );

      return res.json({
        success: true,
        environment: "sandbox",
        message:
          "Dwolla Sandbox connection verified. No customer, funding source, transfer, or bank record was created."
      });

    } catch (error) {
      console.error(
        "Dwolla Sandbox connection test error:",
        error
      );

      return res.status(502).json({
        error:
          "Unable to complete the Dwolla Sandbox connection test."
      });
    }
  }
);
// Notification configuration check
app.get('/notification-config', (req, res) => {
  const resendConfigured =
    !!process.env.RESEND_API_KEY;

  const senderConfigured =
    !!process.env.RESEND_FROM_EMAIL;

  const jobSecretConfigured =
    !!process.env.NOTIFICATION_JOB_SECRET;

  return res.json({
    ok: true,
    resend_configured: resendConfigured,
    sender_configured: senderConfigured,
    notification_job_secret_configured:
      jobSecretConfigured,
  });
});
function escapeEmailHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
function validEmailAddress(value) {
  const email = String(value || "")
    .trim()
    .toLowerCase();

  /*
    Basic boundary validation. Resend performs provider-side
    validation and delivery handling after this request.
  */
  return (
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

function hashInvitationToken(token) {
  return crypto
    .createHash("sha256")
    .update(String(token || ""), "utf8")
    .digest("hex");
}
const TRACKER_MEMBER_LIMIT = 5;

async function reserveTrackerInvitationSeat({
  trackerId,
  ownerUserId,
  recipientEmail,
  tokenHash
}) {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    /*
      Lock the tracker row so two invitation requests cannot both
      count the same remaining seat and overfill the tracker.
    */
    const { rows: trackerRows } =
      await client.query(
        `
        select
          id,
          name
        from public.trackers
        where id = $1
          and owner_id = $2
        limit 1
        for update
        `,
        [
          trackerId,
          ownerUserId
        ]
      );

    const tracker = trackerRows[0];

    if (!tracker) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return {
        ok: false,
        status: 403,
        error:
          "Only the tracker owner can send invitation emails."
      };
    }

    /*
      Do not send an unnecessary invitation to someone who already
      has membership in this tracker.
    */
    const { rows: existingMemberRows } =
      await client.query(
        `
        select 1
        from public.tracker_members as member

        join auth.users as account
          on account.id = member.user_id

        where member.tracker_id = $1
          and lower(account.email) = $2
        limit 1
        `,
        [
          tracker.id,
          recipientEmail
        ]
      );

    if (existingMemberRows.length) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return {
        ok: false,
        status: 409,
        error:
          "This person is already a member of this tracker."
      };
    }

    /*
      Re-sending an invitation replaces the prior unused invitation
      for this tracker and email address before capacity is counted.
    */
    await client.query(
      `
      update public.tracker_invitations
      set revoked_at = now()

      where tracker_id = $1
        and lower(recipient_email) = $2
        and used_at is null
        and revoked_at is null
      `,
      [
        tracker.id,
        recipientEmail
      ]
    );

    const { rows: memberCountRows } =
      await client.query(
        `
        select count(*)::int as member_count
        from public.tracker_members
        where tracker_id = $1
        `,
        [tracker.id]
      );

    const { rows: pendingInvitationRows } =
      await client.query(
        `
        select count(*)::int as pending_invitation_count
        from public.tracker_invitations
        where tracker_id = $1
          and used_at is null
          and revoked_at is null
          and expires_at > now()
        `,
        [tracker.id]
      );

    const memberCount =
      Number(
        memberCountRows[0]?.member_count || 0
      );

    const pendingInvitationCount =
      Number(
        pendingInvitationRows[0]
          ?.pending_invitation_count || 0
      );

    /*
      Pending invitations reserve seats. For example:
      3 members + 2 active invitations = full capacity.
    */
    if (
      memberCount +
      pendingInvitationCount >=
      TRACKER_MEMBER_LIMIT
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return {
        ok: false,
        status: 409,
        error:
          "This tracker has reached its five-member limit. Remove a member or allow a pending invitation to expire before inviting someone else."
      };
    }

    const { rows: invitationRows } =
      await client.query(
        `
        insert into public.tracker_invitations (
          tracker_id,
          recipient_email,
          token_hash,
          role,
          created_by,
          expires_at
        )
        values (
          $1, $2, $3, 'editor', $4,
          now() + interval '7 days'
        )
        returning
          id,
          expires_at
        `,
        [
          tracker.id,
          recipientEmail,
          tokenHash,
          ownerUserId
        ]
      );

    await client.query("COMMIT");
    transactionStarted = false;

    return {
      ok: true,
      tracker,
      invitation: invitationRows[0]
    };

  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error(
          "Tracker invitation reservation rollback error:",
          rollbackError
        );
      }
    }

    throw error;

  } finally {
    client.release();
  }
}
/*
  Sends a tracker invitation using the same Resend configuration used

   A valid Supabase user token is required. The sender must be both:
  - a member of the specified tracker; and
  - that tracker's owner.

  The invite code is read only from the server database. It is never
  accepted from the browser as an authority.
*/
app.post(
  "/send-tracker-invitation",
  requireVerifiedTrackerMember,
  async (req, res) => {
    let invitationId = null;

    try {
      if (
      !resend ||
!process.env.RESEND_FROM_EMAIL?.trim()
      ) {
        return res.status(503).json({
          error:
            "Email invitations are not configured on the backend."
        });
      }

      const recipientEmail = String(
        req.body?.recipient_email || ""
      )
        .trim()
        .toLowerCase();

      if (!validEmailAddress(recipientEmail)) {
        return res.status(400).json({
          error:
            "Enter a valid recipient email address."
        });
      }

      const appBaseUrl = String(
        process.env.APP_BASE_URL || ""
      )
        .trim()
        .replace(/\/+$/, "");

      if (!/^https:\/\//i.test(appBaseUrl)) {
        return res.status(500).json({
          error:
            "The application invitation URL is not configured."
        });
      }

      const rawToken = crypto
        .randomBytes(32)
        .toString("base64url");

      const tokenHash =
        hashInvitationToken(rawToken);
/*
  Existing Deadbeat Tracker users retain the current Resend tracker
  invitation flow. New recipients receive a Supabase Auth account
  invitation instead.
*/
const { rows: existingAccountRows } =
  await pool.query(
    `
    select id
    from auth.users
    where lower(email) = $1
    limit 1
    `,
    [recipientEmail]
  );

const recipientAlreadyHasAccount =
  existingAccountRows.length > 0;
      const seatReservation =
        await reserveTrackerInvitationSeat({
          trackerId:
            req.authenticatedTrackerId,

          ownerUserId:
            req.authenticatedUserId,

          recipientEmail,
          tokenHash
        });

      if (!seatReservation.ok) {
        return res.status(
          seatReservation.status
        ).json({
          error:
            seatReservation.error
        });
      }

      const tracker =
        seatReservation.tracker;

      const invitation =
        seatReservation.invitation;

      invitationId =
        invitation.id;

      const invitationUrl =
        `${appBaseUrl}/?invite=${
          encodeURIComponent(rawToken)
        }`;

      const trackerName = String(
        tracker.name || "Deadbeat Tracker"
      ).trim();

      const safeTrackerName =
        escapeEmailHtml(trackerName);

      const safeInvitationUrl =
        escapeEmailHtml(invitationUrl);
const configuredLogoUrl = String(
  process.env.APP_LOGO_URL || ""
).trim();

const safeLogoUrl =
  /^https:\/\//i.test(configuredLogoUrl)
    ? escapeEmailHtml(configuredLogoUrl)
    : "";
/*
  New recipients receive a Deadbeat-branded Resend email containing
  a secure Supabase-generated account-setup link.

  Existing account holders skip this block and continue to the
  existing Resend tracker invitation below.
*/
if (!recipientAlreadyHasAccount) {
  const accountSetupReturnUrl =
    `${appBaseUrl}/?invite=${encodeURIComponent(
      rawToken
    )}&mode=invite`;

  let generatedInvite = null;

  try {
    /*
      This helper will replace sendSupabaseAccountInvitation().
      It generates the link but does not send any email.
    */
    generatedInvite =
      await generateSupabaseInviteActionLink({
        recipientEmail,
        redirectTo: accountSetupReturnUrl,
        trackerName
      });

    const safeAccountSetupLink =
      escapeEmailHtml(
        generatedInvite.actionLink
      );

    const { data, error } =
      await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL,
        to: [recipientEmail],

        subject:
          `Set up your account and join ${trackerName}`,

        html: `
          <div style="
            margin:0 0 22px;
            text-align:center;
          ">
            ${
              safeLogoUrl
                ? `
                  <img
                    src="${safeLogoUrl}"
                    alt="Deadbeat Tracker"
                    width="180"
                    style="
                      display:inline-block;
                      width:180px;
                      max-width:100%;
                      height:auto;
                      border:0;
                      outline:none;
                      text-decoration:none;
                    ">
                `
                : `
                  <div style="
                    color:#12355b;
                    font-family:Arial, Helvetica, sans-serif;
                    font-size:24px;
                    font-weight:700;
                  ">
                    Deadbeat Tracker
                  </div>
                `
            }
          </div>

          <h2 style="
            margin:0 0 16px;
            color:#12355b;
            font-family:Arial, Helvetica, sans-serif;
          ">
            You're invited to join Deadbeat Tracker
          </h2>

          <p>
            You have been invited to collaborate on
            <b>${safeTrackerName}</b>.
          </p>

          <p>
            Set a password to finish creating your account.
            You will then join this shared tracker automatically.
          </p>

          <p style="margin:24px 0">
            <a
              href="${safeAccountSetupLink}"
              style="
                display:inline-block;
                padding:12px 18px;
                background:#12355b;
                color:#ffffff;
                border-radius:6px;
                font-weight:700;
                text-decoration:none;
              ">
              Set Up Account and Join Tracker
            </a>
          </p>

          <p>
            This invitation is tied to
            <b>${escapeEmailHtml(recipientEmail)}</b>,
            expires in seven days, and can be used only once.
          </p>

          <p>
            If you were not expecting this invitation, you may
            ignore this email.
          </p>
        `,

        text: [
          `You are invited to collaborate on ${trackerName}.`,
          "",
          "Set a password and join the shared tracker:",
          generatedInvite.actionLink,
          "",
          `This invitation is for ${recipientEmail}, expires in seven days, and can be used only once.`
        ].join("\n")
      });

    if (error) {
      throw new Error(
        error.message ||
        "Resend could not send the account-setup invitation."
      );
    }

    console.log(
      "New-recipient account setup email sent:",
      {
        tracker_id: tracker.id,
        invitation_id: invitationId,
        sent_by: req.authenticatedUserId,
        resend_id: data?.id || null
      }
    );

   return res.json({
  success: true,
  message:
    "Invitation email sent. The recipient can use the secure link to join the shared tracker.",
  expires_at: invitation.expires_at,
  resend_id: data?.id || null
});
  } catch (accountInviteError) {
    /*
      Revoke the tracker invitation if the generated account link or
      branded Resend email cannot be delivered.
    */
    await pool.query(
      `
      update public.tracker_invitations
      set revoked_at = now()
      where id = $1
      `,
      [invitationId]
    );

    /*
      The new replacement helper returns the newly created Auth user
      ID. Remove that pending account when email delivery fails.
    */
    if (generatedInvite?.userId) {
      try {
        await deleteGeneratedSupabaseUser(
          generatedInvite.userId
        );
      } catch (cleanupError) {
        console.error(
          "Unable to remove unemailed invited Auth user:",
          cleanupError
        );
      }
    }

    console.error(
      "New-recipient account setup email error:",
      accountInviteError
    );

    return res.status(502).json({
      error:
        "The account-setup invitation could not be sent."
    });
  }
}
         /*
        Existing account holder:
        preserve the original tracker-invitation experience.
      */
      const { data, error } =
        await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL,
          to: [recipientEmail],

          subject:
            `Invitation to join ${trackerName}`,

          html: `
            <div style="
              margin:0 0 22px;
              text-align:center;
            ">
              ${
                safeLogoUrl
                  ? `
                    <img
                      src="${safeLogoUrl}"
                      alt="Deadbeat Tracker"
                      width="180"
                      style="
                        display:inline-block;
                        width:180px;
                        max-width:100%;
                        height:auto;
                        border:0;
                        outline:none;
                        text-decoration:none;
                      ">
                  `
                  : `
                    <div style="
                      color:#12355b;
                      font-family:Arial, Helvetica, sans-serif;
                      font-size:24px;
                      font-weight:700;
                    ">
                      Deadbeat Tracker
                    </div>
                  `
              }
            </div>

            <h2 style="
              margin:0 0 16px;
              color:#12355b;
              font-family:Arial, Helvetica, sans-serif;
            ">
              You're invited to join Deadbeat Tracker
            </h2>

            <p>
              You have been invited to collaborate on
              <b>${safeTrackerName}</b>.
            </p>

            <p style="margin:24px 0">
              <a
                href="${safeInvitationUrl}"
                style="
                  display:inline-block;
                  padding:12px 18px;
                  background:#12355b;
                  color:#ffffff;
                  border-radius:6px;
                  font-weight:700;
                  text-decoration:none;
                ">
                Open Deadbeat Tracker and Join
              </a>
            </p>

            <p>
              Sign in with the same email address that received
              this invitation.
            </p>

            <p>
              This invitation expires in seven days and can be used
              only once.
            </p>

            <p>
              If you were not expecting this invitation, you may
              ignore this email.
            </p>
          `,

          text: [
            `You are invited to collaborate on ${trackerName}.`,
            "",
            "Open Deadbeat Tracker and join this shared tracker:",
            invitationUrl,
            "",
            `This invitation is for ${recipientEmail}, expires in seven days, and can be used only once.`
          ].join("\n")
        });

      if (error) {
        await pool.query(
          `
          update public.tracker_invitations
          set revoked_at = now()
          where id = $1
          `,
          [invitationId]
        );

        console.error(
          "Resend tracker invitation error:",
          error
        );

        return res.status(502).json({
          error:
            "The email provider could not send the tracker invitation."
        });
      }

      console.log(
        "Existing-user tracker invitation email sent:",
        {
          tracker_id: tracker.id,
          invitation_id: invitationId,
          sent_by: req.authenticatedUserId,
          resend_id: data?.id || null
        }
      );

return res.json({
  success: true,
  message:
    "Invitation email sent. The recipient can use the secure link to join the shared tracker.",
  expires_at: invitation.expires_at,
  resend_id: data?.id || null
});

    } catch (error) {
      console.error(
        "send-tracker-invitation error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to send the tracker invitation email."
      });
    }
  }
);   
/*
  Returns only the recipient email for a valid, unused invitation.
  This lets the frontend prefill Sign In and Create Account without
  placing the email address in the invitation URL.
*/
app.post(
  "/tracker-invitation-context",
  async (req, res) => {
    try {
      const rawToken = String(
        req.body?.invite_token || ""
      ).trim();

      if (
        rawToken.length < 20 ||
        rawToken.length > 300
      ) {
        return res.status(400).json({
          error: "This invitation is invalid or has expired."
        });
      }

      const tokenHash =
        hashInvitationToken(rawToken);

      const { rows } = await pool.query(
        `
        select
          recipient_email
        from public.tracker_invitations
        where token_hash = $1
          and used_at is null
          and revoked_at is null
          and expires_at > now()
        limit 1
        `,
        [tokenHash]
      );

      const invitation = rows[0];

      if (!invitation) {
        return res.status(400).json({
          error: "This invitation is invalid, expired, revoked, or already used."
        });
      }

      return res.json({
        recipient_email:
          String(invitation.recipient_email || "")
            .trim()
            .toLowerCase()
      });

    } catch (error) {
      console.error(
        "tracker-invitation-context error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to prepare this tracker invitation."
      });
    }
  }
);
app.post(
  "/accept-tracker-invitation",
  requireVerifiedUser,
  async (req, res) => {
    const rawToken = String(
      req.body?.invite_token || ""
    ).trim();

    if (
      rawToken.length < 20 ||
      rawToken.length > 300
    ) {
      return res.status(400).json({
        error:
          "This tracker invitation is invalid or has expired."
      });
    }

    const tokenHash =
      hashInvitationToken(rawToken);

    const client = await pool.connect();
    let transactionStarted = false;

    try {
      await client.query("BEGIN");
      transactionStarted = true;

      /*
        First identify the tracker without locking the invitation.
        The authoritative invitation lookup occurs again after the
        tracker row has been locked.
      */
      const { rows: invitationPointerRows } =
        await client.query(
          `
          select tracker_id
          from public.tracker_invitations
          where token_hash = $1
            and used_at is null
            and revoked_at is null
            and expires_at > now()
          limit 1
          `,
          [tokenHash]
        );

      const invitationPointer =
        invitationPointerRows[0];

      if (!invitationPointer) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "This tracker invitation is invalid, expired, revoked, or already used."
        });
      }

      /*
        Every invitation-send and invitation-accept request locks the
        tracker first. This consistent lock order prevents a deadlock
        if an owner resends an invitation while a recipient accepts it.
      */
      const { rows: trackerRows } =
        await client.query(
          `
          select id
          from public.trackers
          where id = $1
          limit 1
          for update
          `,
          [invitationPointer.tracker_id]
        );

      if (!trackerRows.length) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(404).json({
          error:
            "This tracker is no longer available."
        });
      }

      /*
        With the tracker locked, re-read and lock the invitation.
        This is the authoritative one-time-token validation.
      */
      const { rows: invitationRows } =
        await client.query(
          `
          select
            invitation.id,
            invitation.tracker_id,
            invitation.recipient_email,
            invitation.role,
            tracker.name as tracker_name

          from public.tracker_invitations as invitation

          join public.trackers as tracker
            on tracker.id = invitation.tracker_id

          where invitation.token_hash = $1
            and invitation.tracker_id = $2
            and invitation.used_at is null
            and invitation.revoked_at is null
            and invitation.expires_at > now()

          for update of invitation
          `,
          [
            tokenHash,
            invitationPointer.tracker_id
          ]
        );

      const invitation = invitationRows[0];

      if (!invitation) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "This tracker invitation is invalid, expired, revoked, or already used."
        });
      }

      if (
        String(invitation.recipient_email)
          .trim()
          .toLowerCase() !==
        req.authenticatedUserEmail
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(403).json({
          error:
            "Sign in with the email address that received this tracker invitation."
        });
      }

      /*
        A duplicate invitation for an existing member can be safely
        consumed without requiring another available tracker seat.
      */
      const { rows: existingMemberRows } =
        await client.query(
          `
          select 1
          from public.tracker_members
          where tracker_id = $1
            and user_id = $2
          limit 1
          `,
          [
            invitation.tracker_id,
            req.authenticatedUserId
          ]
        );

      if (!existingMemberRows.length) {
        const { rows: memberCountRows } =
          await client.query(
            `
            select count(*)::int as member_count
            from public.tracker_members
            where tracker_id = $1
            `,
            [invitation.tracker_id]
          );

        const memberCount =
          Number(
            memberCountRows[0]?.member_count || 0
          );

        if (
          memberCount >=
          TRACKER_MEMBER_LIMIT
        ) {
          await client.query("ROLLBACK");
          transactionStarted = false;

          return res.status(409).json({
            error:
              "This tracker has reached its five-member limit. Ask the tracker owner to remove a member before accepting this invitation."
          });
        }
      }

      await client.query(
        `
        insert into public.tracker_members (
          tracker_id,
          user_id,
          role
        )
        values ($1, $2, $3)
        on conflict do nothing
        `,
        [
          invitation.tracker_id,
          req.authenticatedUserId,
          invitation.role
        ]
      );

      await client.query(
        `
        update public.tracker_invitations
        set
          used_at = now(),
          accepted_by_user_id = $2

        where id = $1
        `,
        [
          invitation.id,
          req.authenticatedUserId
        ]
      );

      await client.query("COMMIT");
      transactionStarted = false;

      console.log(
        "One-time tracker invitation accepted:",
        {
          invitation_id: invitation.id,
          tracker_id: invitation.tracker_id,
          accepted_by: req.authenticatedUserId
        }
      );
const billingSync =
  await syncTrackerMemberSeats(
    invitation.tracker_id
  );
     return res.json({
  success: true,
  tracker_id: invitation.tracker_id,
  tracker_name: invitation.tracker_name,
  role: invitation.role,
  billing_sync: billingSync
});
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error(
            "Invitation acceptance rollback error:",
            rollbackError
          );
        }
      }

      console.error(
        "accept-tracker-invitation error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to accept the tracker invitation."
      });

    } finally {
      client.release();
    }
  }
);
/*
  SHARED TRACKER MEMBER MANAGEMENT

  Only the tracker owner may view or remove shared members.
*/
app.get(
  "/tracker-members",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const trackerId =
        req.authenticatedTrackerId;

      const ownerUserId =
        req.authenticatedUserId;

      const { rows: trackerRows } =
        await pool.query(
          `
          select owner_id
          from public.trackers
          where id = $1
          limit 1
          `,
          [trackerId]
        );

      const tracker = trackerRows[0];

      if (
        !tracker ||
        tracker.owner_id !== ownerUserId
      ) {
        return res.status(403).json({
          error:
            "Only the tracker owner can manage shared members."
        });
      }

      const { rows: members } =
        await pool.query(
          `
select
  member.user_id,
  member.role,
  profile.display_name,
  account.email

from public.tracker_members as member

left join public.profiles as profile
  on profile.id = member.user_id

left join auth.users as account
  on account.id = member.user_id

          where member.tracker_id = $1

          order by
            case
              when member.user_id = $2 then 0
              else 1
            end,
            coalesce(profile.display_name, '')
          `,
          [
            trackerId,
            ownerUserId
          ]
        );

      return res.json({
        members: members.map(member => ({
          user_id: member.user_id,

          display_name:
            member.display_name ||
            "Tracker Member",
email:
  String(member.email || "")
    .trim()
    .toLowerCase(),
          role:
            member.user_id === ownerUserId
              ? "owner"
              : member.role || "editor",

          is_owner:
            member.user_id === ownerUserId
        }))
      });

    } catch (error) {
      console.error(
        "tracker-members error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to load shared tracker members."
      });
    }
  }
);

app.delete(
  "/tracker-members/:memberUserId",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const trackerId =
        req.authenticatedTrackerId;

      const ownerUserId =
        req.authenticatedUserId;

      const memberUserId = String(
        req.params.memberUserId || ""
      ).trim();

      if (!memberUserId) {
        return res.status(400).json({
          error: "A tracker member is required."
        });
      }

      const { rows: trackerRows } =
        await pool.query(
          `
          select owner_id
          from public.trackers
          where id = $1
          limit 1
          `,
          [trackerId]
        );

      const tracker = trackerRows[0];

      if (
        !tracker ||
        tracker.owner_id !== ownerUserId
      ) {
        return res.status(403).json({
          error:
            "Only the tracker owner can remove shared members."
        });
      }

      /*
        Never allow the owner to remove themself.
      */
      if (memberUserId === ownerUserId) {
        return res.status(400).json({
          error:
            "The tracker owner cannot be removed."
        });
      }

      const removalResult =
        await pool.query(
          `
          delete from public.tracker_members
          where tracker_id = $1
            and user_id = $2

          returning user_id
          `,
          [
            trackerId,
            memberUserId
          ]
        );

      if (!removalResult.rowCount) {
        return res.status(404).json({
          error:
            "That member is no longer part of this tracker."
        });
      }
const billingSync =
  await syncTrackerMemberSeats(
    trackerId
  );
      return res.json({
        success: true,
        message:
          "Member removed from the shared tracker.",
        billing_sync: billingSync
      });

    } catch (error) {
      console.error(
        "remove-tracker-member error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to remove the tracker member."
      });
    }
  }
);
// Send a protected test email through Resend
app.post('/send-test-notification-email', async (req, res) => {
 
  const jobSecret =
    req.headers['x-notification-job-secret'];

  if (
    !jobSecret ||
    jobSecret !== process.env.NOTIFICATION_JOB_SECRET
  ) {
    return res.status(401).json({
      error: 'Unauthorized notification job request',
    });
  }
if (!resend || !process.env.RESEND_FROM_EMAIL?.trim()) {
  return res.status(503).json({
    error: "Test email is unavailable because email is not configured."
  });
}
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({
      error: 'email is required',
    });
  }

  try {
    const { data, error } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL,
      to: [email],
      subject: 'Deadbeat Tracker — Email Notification Test',
      html: `
        <h2>Deadbeat Tracker Email Test</h2>
        <p>
          Your Resend email notification configuration is working.
        </p>
        <p>
          Minimum-payment alerts will be sent from this address
          after the scheduled notification job is added.
        </p>
      `,
    });

    if (error) {
      console.error('Resend test email error:', error);

      return res.status(500).json({
        error: 'Resend failed to send the test email',
        details: error,
      });
    }

    return res.json({
      success: true,
      message: 'Test email sent',
      resend_id: data?.id || null,
    });

  } catch (err) {
    console.error('send-test-notification-email error:', err);

    return res.status(500).json({
      error: 'Unexpected test-email failure',
      details: err.message || String(err),
    });
  }
});
// Trace route to help debugging connectivity
app.get('/trace', (req, res) => {
  console.log('TRACE endpoint hit');
  res.json({
    ok: true,
    message: 'Trace endpoint reached',
    time: new Date().toISOString(),
    host: req.headers.host || null,
    userAgent: req.headers['user-agent'] || null,
  });
});

// Map a credit card to a linked bank account
app.post(
  '/card-plaid-mapping',
  requireVerifiedTrackerMember,
  async (req, res) => {
  console.log('CARD-PLAID-MAPPING endpoint hit');

  const authHeader = req.headers.authorization || '';
  const jwt = authHeader.replace('Bearer ', '').trim();
  if (!jwt) {
    console.log('CARD-PLAID-MAPPING missing JWT');
    return res.status(401).json({ error: 'Missing JWT' });
  }

  const { tracker_id, card_id, linked_account_id } = req.body;
  if (!tracker_id || !card_id || !linked_account_id) {
    console.log('CARD-PLAID-MAPPING missing fields', {
      trackerIdPresent: !!tracker_id,
      cardIdPresent: !!card_id,
      linkedAccountIdPresent: !!linked_account_id,
    });
    return res.status(400).json({ error: 'tracker_id, card_id, and linked_account_id are required' });
  }

  const client = await pool.connect();
  try {
    console.log('CARD-PLAID-MAPPING: upserting for card_id', card_id, 'linked_account_id', linked_account_id);

    // Strategy: one mapping per card.
    // If a card already has a mapping, update it to the new linked_account_id.
    await client.query(
      `
      insert into public.card_plaid_mappings (tracker_id, card_id, linked_account_id)
      values ($1, $2, $3)
      on conflict (card_id) do update set
        tracker_id = excluded.tracker_id,
        linked_account_id = excluded.linked_account_id
      `,
      [tracker_id, card_id, linked_account_id],
    );

    console.log('CARD-PLAID-MAPPING: success for card_id', card_id);
    return res.json({ success: true });
  } catch (err) {
    console.error('card-plaid-mapping error FULL:', err);
    return res.status(500).json({
      error: 'Failed to save card mapping',
      details: err.message || String(err),
    });
  } finally {
    client.release();
  }
});

// Get card → linked account mappings for a tracker
app.get(
  '/card-plaid-mappings',
  requireVerifiedTrackerMember,
  async (req, res) => {
  console.log('CARD-PLAID-MAPPINGS endpoint hit');

  const authHeader = req.headers.authorization || '';
  const jwt = authHeader.replace('Bearer ', '').trim();
  if (!jwt) {
    console.log('CARD-PLAID-MAPPINGS missing JWT');
    return res.status(401).json({ error: 'Missing JWT' });
  }

  const { tracker_id } = req.query;
  if (!tracker_id) {
    console.log('CARD-PLAID-MAPPINGS missing tracker_id');
    return res.status(400).json({ error: 'tracker_id is required' });
  }

  const client = await pool.connect();
  try {
    console.log('CARD-PLAID-MAPPINGS: fetching for tracker_id', tracker_id);

    const { rows } = await client.query(
      `
      select
        id,
        tracker_id,
        card_id,
        linked_account_id,
        created_at
      from public.card_plaid_mappings
      where tracker_id = $1
      `,
      [tracker_id],
    );

    console.log('CARD-PLAID-MAPPINGS: found', rows.length, 'mappings');
    return res.json({ mappings: rows });
  } catch (err) {
    console.error('card-plaid-mappings error FULL:', err);
    return res.status(500).json({
      error: 'Failed to fetch card mappings',
      details: err.message || String(err),
    });
  } finally {
    client.release();
  }
});

// Create a Plaid Link token
app.post(
  '/create-link-token',
  requireVerifiedTrackerMember,
  async (req, res) => {
  console.log('CREATE-LINK-TOKEN endpoint hit');

  try {
    const authHeader = req.headers.authorization || '';
    const jwt = authHeader.replace('Bearer ', '').trim();

    if (!jwt) {
      console.log('CREATE-LINK-TOKEN missing JWT');
      return res.status(401).json({ error: 'Missing JWT' });
    }

    const { tracker_id } = req.body;
    if (!tracker_id) {
      console.log('CREATE-LINK-TOKEN missing tracker_id');
      return res.status(400).json({ error: 'tracker_id is required' });
    }

    console.log('CREATE-LINK-TOKEN for tracker_id:', tracker_id);

    const request = {
    user: {  client_user_id: req.authenticatedUserId
}, 
      client_name: 'Deadbeat Tracker',
      products: ['auth', 'transactions'],
      country_codes: ['US'],
      language: 'en',
    };

    const response = await plaidClient.linkTokenCreate(request);
    console.log('CREATE-LINK-TOKEN success');

    return res.json({ link_token: response.data.link_token });
  } catch (err) {
    console.error('create-link-token error FULL:', err);
    if (err.response && err.response.data) {
      console.error('create-link-token error RESPONSE DATA:', err.response.data);
    }
    return res.status(500).json({
      error: 'Failed to create link token',
      details: err.response?.data || err.message || String(err),
    });
  }
});

// Exchange public_token and store accounts
app.post(
  '/exchange-public-token',
  requireVerifiedTrackerMember,
  async (req, res) => {
    console.log('EXCHANGE-PUBLIC-TOKEN endpoint hit');

    const { public_token } = req.body || {};

    /*
      Do not trust tracker_id or user identity from the browser
      after middleware verification. Use the middleware-derived
      values instead.
    */
    const trackerId = req.authenticatedTrackerId;
    const authenticatedUserId = req.authenticatedUserId;

    if (!public_token) {
      console.log('EXCHANGE-PUBLIC-TOKEN missing public_token');

      return res.status(400).json({
        error: 'public_token is required',
      });
    }

    if (!trackerId || !authenticatedUserId) {
      console.error(
        'EXCHANGE-PUBLIC-TOKEN missing verified tracker or user identity.'
      );

      return res.status(500).json({
        error: 'Verified tracker authorization was not available.',
      });
    }

    console.log(
      'EXCHANGE-PUBLIC-TOKEN for verified tracker_id:',
      trackerId
    );

    const client = await pool.connect();
    let transactionStarted = false;

    try {
      /*
        Perform Plaid network requests before opening the database
        transaction so a slow provider response does not hold a
        database lock unnecessarily.
      */
      console.log(
        'EXCHANGE-PUBLIC-TOKEN: calling itemPublicTokenExchange'
      );

      const tokenResponse =
        await plaidClient.itemPublicTokenExchange({
          public_token,
        });

      const access_token = tokenResponse.data.access_token;
      const item_id = tokenResponse.data.item_id;

      console.log(
        'EXCHANGE-PUBLIC-TOKEN: got item_id',
        item_id
      );

      console.log(
        'EXCHANGE-PUBLIC-TOKEN: calling accountsGet'
      );

      const accountsResponse =
        await plaidClient.accountsGet({
          access_token,
        });

      const accounts = accountsResponse.data.accounts || [];

      console.log(
        'EXCHANGE-PUBLIC-TOKEN: received',
        accounts.length,
        'accounts'
      );

      await client.query('BEGIN');
      transactionStarted = true;

      /*
        Ownership check for an existing Plaid Item.

        Allowed:
        - new Item;
        - same owner relinking;
        - legacy unclaimed Item being claimed by the verified user.

        Blocked:
        - assigning another tracker's Item to this tracker;
        - taking ownership from another tracker member.
      */
      const existingItemResult = await client.query(
        `
        select
          tracker_id,
          owner_user_id
        from public.plaid_items
        where plaid_item_id = $1
        for update
        `,
        [item_id]
      );

      const existingItem = existingItemResult.rows[0];

      if (
        existingItem &&
        (
          existingItem.tracker_id !== trackerId ||
          (
            existingItem.owner_user_id &&
            existingItem.owner_user_id !== authenticatedUserId
          )
        )
      ) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(403).json({
          error:
            'This linked institution is already associated with another tracker member or tracker.',
        });
      }

      console.log(
        'EXCHANGE-PUBLIC-TOKEN: upserting into plaid_items'
      );

      /*
        The conflict WHERE clause also protects against a rare
        concurrent link attempt occurring after the preceding check.
      */
      const plaidItemUpsert = await client.query(
        `
        insert into public.plaid_items (
          tracker_id,
          plaid_item_id,
          access_token,
          owner_user_id
        )
        values ($1, $2, $3, $4)

        on conflict (plaid_item_id)
        do update set
          access_token = excluded.access_token,
          owner_user_id = coalesce(
            public.plaid_items.owner_user_id,
            excluded.owner_user_id
          )

        where public.plaid_items.tracker_id =
              excluded.tracker_id
          and (
            public.plaid_items.owner_user_id is null
            or public.plaid_items.owner_user_id =
               excluded.owner_user_id
          )

        returning plaid_item_id
        `,
        [
          trackerId,
          item_id,
          encryptPlaidAccessToken(access_token),
          authenticatedUserId,
        ]
      );

      if (!plaidItemUpsert.rows.length) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(403).json({
          error:
            'The linked institution could not be assigned to this tracker member.',
        });
      }

      console.log(
        'EXCHANGE-PUBLIC-TOKEN: upserting into linked_accounts'
      );

      for (const acct of accounts) {
        const {
          account_id,
          name,
          mask,
          official_name,
          subtype,
          type,
          balances,
        } = acct;

        /*
          Check whether this individual account has already been
          claimed by another tracker or tracker member.
        */
        const existingLinkedAccountResult =
          await client.query(
            `
            select
              tracker_id,
              owner_user_id
            from public.linked_accounts
            where plaid_account_id = $1
            for update
            `,
            [account_id]
          );

        const existingLinkedAccount =
          existingLinkedAccountResult.rows[0];

        if (
          existingLinkedAccount &&
          (
            existingLinkedAccount.tracker_id !== trackerId ||
            (
              existingLinkedAccount.owner_user_id &&
              existingLinkedAccount.owner_user_id !==
                authenticatedUserId
            )
          )
        ) {
          await client.query('ROLLBACK');
          transactionStarted = false;

          return res.status(403).json({
            error:
              'A linked bank account is already associated with another tracker member or tracker.',
          });
        }

        const linkedAccountUpsert =
          await client.query(
            `
            insert into public.linked_accounts (
              tracker_id,
              plaid_item_id,
              plaid_account_id,
              owner_user_id,
              institution_name,
              plaid_account_name,
              plaid_account_mask,
              plaid_account_type,
              plaid_account_subtype,
              current_balance,
              available_balance
            )
            values (
              $1, $2, $3, $4, $5,
              $6, $7, $8, $9, $10, $11
            )

            on conflict (plaid_account_id)
            do update set
              plaid_item_id = excluded.plaid_item_id,
              owner_user_id = coalesce(
                public.linked_accounts.owner_user_id,
                excluded.owner_user_id
              ),
              institution_name = excluded.institution_name,
              plaid_account_name =
                excluded.plaid_account_name,
              plaid_account_mask =
                excluded.plaid_account_mask,
              plaid_account_type =
                excluded.plaid_account_type,
              plaid_account_subtype =
                excluded.plaid_account_subtype,
              current_balance =
                excluded.current_balance,
              available_balance =
                excluded.available_balance

            where public.linked_accounts.tracker_id =
                  excluded.tracker_id
              and (
                public.linked_accounts.owner_user_id is null
                or public.linked_accounts.owner_user_id =
                   excluded.owner_user_id
              )

            returning id
            `,
            [
              trackerId,
              item_id,
              account_id,
              authenticatedUserId,
              official_name || name || null,
              name || official_name || 'Account',
              mask || null,
              type || null,
              subtype || null,
              balances?.current ?? null,
              balances?.available ?? null,
            ]
          );

        if (!linkedAccountUpsert.rows.length) {
          await client.query('ROLLBACK');
          transactionStarted = false;

          return res.status(403).json({
            error:
              'A linked bank account could not be assigned to this tracker member.',
          });
        }
      }

      await client.query('COMMIT');
      transactionStarted = false;

      console.log(
        'EXCHANGE-PUBLIC-TOKEN: success for tracker_id',
        trackerId
      );

      return res.json({
        success: true,
        accounts_linked: accounts.length,
      });

    } catch (err) {
      if (transactionStarted) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error(
            'EXCHANGE-PUBLIC-TOKEN rollback error:',
            rollbackError
          );
        }
      }

      console.error('exchange-public-token error FULL:', err);

      if (err.response?.data) {
        console.error(
          'exchange-public-token error RESPONSE DATA:',
          err.response.data
        );
      }

      return res.status(500).json({
        error: 'Failed to exchange public token',
        details:
          err.response?.data ||
          err.message ||
          String(err),
      });

    } finally {
      client.release();
    }
  }
);

// Get linked accounts for a tracker
app.get(
  '/linked-accounts',
  requireVerifiedTrackerMember,
  async (req, res) => {
    console.log('LINKED-ACCOUNTS endpoint hit');

    const authHeader =
      req.headers.authorization || "";

    const jwt = authHeader
      .replace('Bearer ', '')
      .trim();

    if (!jwt) {
      console.log(
        'LINKED-ACCOUNTS missing JWT'
      );

      return res.status(401).json({
        error: 'Missing JWT'
      });
    }

    const { tracker_id } = req.query;

    if (!tracker_id) {
      console.log(
        'LINKED-ACCOUNTS missing tracker_id'
      );

      return res.status(400).json({
        error: 'tracker_id is required'
      });
    }

    console.log(
      'LINKED-ACCOUNTS for tracker_id:',
      tracker_id
    );

    try {
      const { rows } = await pool.query(
        `
        select
          id,
          tracker_id,
          plaid_item_id,
          plaid_account_id,

          coalesce(
            owner_user_id = $2,
            false
          ) as is_owned_by_current_user,

          institution_name,
          plaid_account_name,
          plaid_account_mask,
          plaid_account_type,
          plaid_account_subtype,
          current_balance,
          available_balance,

          balance_refreshed_at,
          balance_refresh_status,
          balance_refresh_error

        from public.linked_accounts

        where tracker_id = $1

        order by
          institution_name,
          plaid_account_name
        `,
        [
          req.authenticatedTrackerId,
          req.authenticatedUserId
        ]
      );

      console.log(
        'LINKED-ACCOUNTS: found',
        rows.length,
        'accounts'
      );

      return res.json({
        accounts: rows
      });

    } catch (err) {
      console.error(
        'linked-accounts error FULL:',
        err
      );

      return res.status(500).json({
        error: 'Failed to fetch linked accounts',
        details:
          err.message || String(err)
      });
    }
  }
);

/*
  STEP 7 — REFRESH PLAID-LINKED ACCOUNT BALANCES
  WITH PER-ACCOUNT STATUS AND ERROR RECORDING

  This route reads balance information only.
  It does not create transfers, move money, or alter
  tracker-ledger balances.
*/
app.post(
  "/refresh-linked-account-balances",
  requireVerifiedTrackerMember,
  async (req, res) => {
    const trackerId = req.authenticatedTrackerId;

    const authenticatedUserId =
      req.authenticatedUserId;

    try {
      const { rows: plaidItems } =
        await pool.query(
          `
          select
            plaid_item_id,
            access_token
          from public.plaid_items
          where tracker_id = $1
            and owner_user_id = $2
          order by created_at asc
          `,
          [
            trackerId,
            authenticatedUserId
          ]
        );

      if (!plaidItems.length) {
        return res.json({
          success: true,
          refreshed_accounts: [],
          errors: [],
          message:
            "No Plaid-linked accounts owned by the signed-in user were available to refresh."
        });
      }

      const refreshedAccounts = [];
      const refreshErrors = [];

      for (const item of plaidItems) {
        try {
          const accessToken =
            decryptPlaidAccessToken(
              item.access_token
            );

          const balanceResponse =
            await plaidClient.accountsBalanceGet({
              access_token: accessToken
            });

          const accounts =
            balanceResponse.data?.accounts || [];

          for (const account of accounts) {
            const updateResult =
              await pool.query(
                `
                update public.linked_accounts
                set
                  current_balance = $3,
                  available_balance = $4,
                  balance_refreshed_at = now(),
                  balance_refresh_status = 'success',
                  balance_refresh_error = null

                where tracker_id = $1
                  and plaid_item_id = $2
                  and plaid_account_id = $5
                  and owner_user_id = $6

                returning
                  id,
                  plaid_item_id,
                  plaid_account_id,
                  institution_name,
                  plaid_account_name,
                  plaid_account_mask,
                  current_balance,
                  available_balance,
                  balance_refreshed_at,
                  balance_refresh_status,
                  balance_refresh_error
                `,
                [
                  trackerId,
                  item.plaid_item_id,
                  account.balances?.current ?? null,
                  account.balances?.available ?? null,
                  account.account_id,
                  authenticatedUserId
                ]
              );

            const refreshedAccount =
              updateResult.rows[0];

            if (!refreshedAccount) {
              continue;
            }

            await pool.query(
              `
              update public.bank_accounts
              set
                live_current_balance = $3,
                live_available_balance = $4,
                live_balance_as_of = $5,
                live_balance_refresh_status = 'success',
                live_balance_refresh_error = null

              where tracker_id = $1
                and plaid_linked_account_id = $2
                and owner_user_id = $6
              `,
              [
                trackerId,
                String(refreshedAccount.id),
                refreshedAccount.current_balance,
                refreshedAccount.available_balance,
                refreshedAccount.balance_refreshed_at,
                authenticatedUserId
              ]
            );

            refreshedAccounts.push(
              refreshedAccount
            );
          }

        } catch (error) {
          const errorMessage = String(
            error?.response?.data?.error_message ||
            error?.response?.data?.display_message ||
            error?.message ||
            error
          ).slice(0, 1000);

          console.error(
            "Plaid balance refresh failed for Item:",
            item.plaid_item_id,
            error
          );

          const failedLinkedAccounts =
            await pool.query(
              `
              update public.linked_accounts
              set
                balance_refresh_status = 'error',
                balance_refresh_error = $4

              where tracker_id = $1
                and plaid_item_id = $2
                and owner_user_id = $3

              returning id
              `,
              [
                trackerId,
                item.plaid_item_id,
                authenticatedUserId,
                errorMessage
              ]
            );

          for (
            const failedAccount of
            failedLinkedAccounts.rows
          ) {
            await pool.query(
              `
              update public.bank_accounts
              set
                live_balance_refresh_status = 'error',
                live_balance_refresh_error = $3

              where tracker_id = $1
                and plaid_linked_account_id = $2
                and owner_user_id = $4
              `,
              [
                trackerId,
                String(failedAccount.id),
                errorMessage,
                authenticatedUserId
              ]
            );
          }

          refreshErrors.push({
            plaid_item_id: item.plaid_item_id,
            error: errorMessage
          });
        }
      }

      console.log(
        "PLAID-BALANCE-REFRESH completed:",
        {
          tracker_id: trackerId,
          refreshed_account_count:
            refreshedAccounts.length,
          error_count: refreshErrors.length
        }
      );

      return res.json({
        success: true,
        refreshed_accounts: refreshedAccounts,
        errors: refreshErrors,
        message:
          refreshErrors.length
            ? "Some account balances were refreshed. See errors for any institutions that could not be refreshed."
            : "Plaid-linked account balances refreshed successfully."
      });

    } catch (error) {
      console.error(
        "refresh-linked-account-balances error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to refresh linked account balances."
      });
    }
  }
);
app.post(
  '/unlink-account',
  requireVerifiedTrackerMember,
  async (req, res) => {
  console.log('UNLINK-ACCOUNT endpoint hit');

  const authHeader = req.headers.authorization || '';
  const jwt = authHeader.replace('Bearer ', '').trim();

  if (!jwt) {
    console.log('UNLINK-ACCOUNT missing JWT');
    return res.status(401).json({ error: 'Missing JWT' });
  }

  const { tracker_id, linked_account_id } = req.body;

  if (!tracker_id || !linked_account_id) {
    console.log('UNLINK-ACCOUNT missing fields', {
      trackerIdPresent: !!tracker_id,
      linkedAccountIdPresent: !!linked_account_id,
    });

    return res.status(400).json({
      error: 'tracker_id and linked_account_id are required',
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const accountResult = await client.query(
      `
select
  id,
  tracker_id,
  plaid_item_id,
  plaid_account_id,
  owner_user_id,
  institution_name,
  plaid_account_name,
  plaid_account_mask
from public.linked_accounts
      where id = $1
        and tracker_id = $2
      for update
      `,
      [linked_account_id, tracker_id],
    );

    if (!accountResult.rows.length) {
      await client.query('ROLLBACK');

      return res.status(404).json({
        error: 'Linked Plaid account not found for this tracker',
      });
    }

    const linkedAccount = accountResult.rows[0];
if (
  linkedAccount.owner_user_id &&
  linkedAccount.owner_user_id !== req.authenticatedUserId
) {
  await client.query('ROLLBACK');

  return res.status(403).json({
    error:
      'Only the tracker member who linked this bank account can unlink it.',
  });
}
    // Remove any card → Plaid account mappings first.
    // This prevents stale mappings from referencing the removed account.
    await client.query(
      `
      delete from public.card_plaid_mappings
      where tracker_id = $1
        and linked_account_id = $2
      `,
      [tracker_id, linked_account_id],
    );

    // Remove the linked account from this tracker.
    await client.query(
      `
      delete from public.linked_accounts
      where id = $1
        and tracker_id = $2
      `,
      [linked_account_id, tracker_id],
    );

    await client.query('COMMIT');

    console.log(
      'UNLINK-ACCOUNT success:',
      linkedAccount.institution_name,
      linkedAccount.plaid_account_name,
    );

    return res.json({
      success: true,
      unlinked_account_id: linked_account_id,
      account: {
        institution_name: linkedAccount.institution_name,
        plaid_account_name: linkedAccount.plaid_account_name,
        plaid_account_mask: linkedAccount.plaid_account_mask,
      },
    });

  } catch (err) {
    await client.query('ROLLBACK');

    console.error('unlink-account error FULL:', err);

    return res.status(500).json({
      error: 'Failed to unlink linked Plaid account',
      details: err.message || String(err),
    });

  } finally {
    client.release();
  }
});
/*
  STEP 4 — SECURE BANK-TRANSFER INTENT

  This route records a pending, server-validated transfer intent.
  It does not submit money movement to any provider yet.
*/
app.post(
  "/create-bank-transfer",
  requireVerifiedTrackerMember,
  async (req, res) => {
    const {
      from_bank_account_id,
      to_bank_account_id,
      amount,
      transfer_date,
      notes,
      idempotency_key,
    } = req.body || {};

    const trackerId = req.authenticatedTrackerId;
    const authenticatedUserId =
      req.authenticatedUserId;

    const normalizedIdempotencyKey = String(
      idempotency_key || ""
    ).trim();

    const normalizedNotes = String(
      notes || ""
    ).trim();

    const amountNumber = Number(amount || 0);
    const amountInCents = Math.round(
      amountNumber * 100
    );

    const normalizedAmount =
      amountInCents / 100;

    const validDateFormat =
      /^\d{4}-\d{2}-\d{2}$/.test(
        String(transfer_date || "")
      );

    const parsedDate = validDateFormat
      ? new Date(`${transfer_date}T00:00:00.000Z`)
      : null;

    const validCalendarDate =
      parsedDate &&
      parsedDate.toISOString().slice(0, 10) ===
        transfer_date;

    if (
      !from_bank_account_id ||
      !to_bank_account_id ||
      !amount ||
      !transfer_date ||
      !normalizedIdempotencyKey
    ) {
      return res.status(400).json({
        error:
          "Source account, destination account, amount, transfer date, and idempotency key are required.",
      });
    }

    if (from_bank_account_id === to_bank_account_id) {
      return res.status(400).json({
        error:
          "Source and destination bank accounts must be different.",
      });
    }

    if (
      !Number.isFinite(amountNumber) ||
      amountInCents <= 0 ||
      Math.abs(amountNumber - normalizedAmount) >
        0.000001
    ) {
      return res.status(400).json({
        error:
          "Enter a valid transfer amount greater than zero with no more than two decimal places.",
      });
    }

    if (!validCalendarDate) {
      return res.status(400).json({
        error:
          "Enter a valid transfer date.",
      });
    }

    if (
      normalizedIdempotencyKey.length < 16 ||
      normalizedIdempotencyKey.length > 200
    ) {
      return res.status(400).json({
        error:
          "The transfer request idempotency key is invalid.",
      });
    }

    const client = await pool.connect();
    let transactionStarted = false;

    try {
      await client.query("BEGIN");
      transactionStarted = true;

      /*
        Idempotency check:
        retrying the same browser request returns the original
        pending intent rather than inserting a duplicate record.
      */
      const existingIntentResult =
        await client.query(
          `
          select
            id,
            tracker_id,
            created_by,
            from_bank_account_id,
            to_bank_account_id,
            amount,
            transfer_date,
            transfer_status
          from public.bank_account_transfers
          where plaid_idempotency_key = $1
          limit 1
          for update
          `,
          [normalizedIdempotencyKey]
        );

      const existingIntent =
        existingIntentResult.rows[0];

      if (existingIntent) {
        const sameRequest =
          existingIntent.tracker_id === trackerId &&
          existingIntent.created_by ===
            authenticatedUserId &&
          existingIntent.from_bank_account_id ===
            from_bank_account_id &&
          existingIntent.to_bank_account_id ===
            to_bank_account_id &&
          Number(existingIntent.amount) ===
            normalizedAmount &&
          String(existingIntent.transfer_date) ===
            transfer_date;

        await client.query("COMMIT");
        transactionStarted = false;

        if (!sameRequest) {
          return res.status(409).json({
            error:
              "This idempotency key was already used for a different transfer request.",
          });
        }

        return res.json({
          success: true,
          idempotent: true,
          transfer_id: existingIntent.id,
          transfer_status:
            existingIntent.transfer_status,
          message:
            "The pending transfer request was already recorded. No money has moved.",
        });
      }

      /*
        Confirm both local bank-account records:
        - belong to this tracker;
        - are active;
        - are Plaid-backed;
        - have the same authenticated owner on both the local
          account and the linked Plaid account.
      */
      const accountsResult = await client.query(
        `
        select
          bank.id,
          bank.active,
          bank.source_type,
          bank.plaid_linked_account_id,
          bank.owner_user_id as bank_owner_user_id,

          linked.id as linked_account_id,
          linked.owner_user_id as linked_owner_user_id

        from public.bank_accounts as bank

        join public.linked_accounts as linked
          on linked.id::text =
             bank.plaid_linked_account_id
         and linked.tracker_id =
             bank.tracker_id

        where bank.tracker_id = $1
          and bank.id in ($2, $3)
        for update
        `,
        [
          trackerId,
          from_bank_account_id,
          to_bank_account_id,
        ]
      );

      if (accountsResult.rows.length !== 2) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "Both selected bank accounts must be active Plaid-linked accounts in this tracker.",
        });
      }

      const accountById = new Map(
        accountsResult.rows.map(account => [
          account.id,
          account,
        ])
      );

      const sourceAccount = accountById.get(
        from_bank_account_id
      );

      const destinationAccount = accountById.get(
        to_bank_account_id
      );

      const accountsAreEligible = [
        sourceAccount,
        destinationAccount,
      ].every(account => {
        const plaidBacked =
          account.source_type === "plaid" ||
          Boolean(account.plaid_linked_account_id);

        const ownedBySignedInUser =
          account.bank_owner_user_id ===
            authenticatedUserId &&
          account.linked_owner_user_id ===
            authenticatedUserId;

        return (
          account &&
          account.active !== false &&
          plaidBacked &&
          ownedBySignedInUser
        );
      });

      if (!accountsAreEligible) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(403).json({
          error:
            "Live transfer requests require two active Plaid-linked bank accounts owned by the signed-in user.",
        });
      }

      /*
        This is intentionally only an intent record.

        - No provider request is submitted.
        - cash_moved remains false.
        - No settled/submitted/provider fields are written.
      */
      const insertResult = await client.query(
        `
        insert into public.bank_account_transfers (
          tracker_id,
          from_bank_account_id,
          to_bank_account_id,
          amount,
          transfer_date,
          notes,
          created_by,

          transfer_mode,
          transfer_status,
          cash_moved,

          plaid_idempotency_key,
          requested_at
        )
        values (
          $1, $2, $3, $4, $5, $6, $7,
          'provider_intent',
          'pending',
          false,
          $8,
          now()
        )
        returning
          id,
          transfer_status,
          requested_at
        `,
        [
          trackerId,
          from_bank_account_id,
          to_bank_account_id,
          normalizedAmount,
          transfer_date,
          normalizedNotes || null,
          authenticatedUserId,
          normalizedIdempotencyKey,
        ]
      );

      const transfer = insertResult.rows[0];

      await client.query("COMMIT");
      transactionStarted = false;

      console.log(
        "BANK-TRANSFER-INTENT created:",
        {
          transfer_id: transfer.id,
          tracker_id: trackerId,
          created_by: authenticatedUserId,
          transfer_status: transfer.transfer_status,
        }
      );

      return res.status(201).json({
        success: true,
        transfer_id: transfer.id,
        transfer_status: transfer.transfer_status,
        requested_at: transfer.requested_at,
        message:
          "Pending transfer intent recorded. No money has moved.",
      });

    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error(
            "BANK-TRANSFER-INTENT rollback error:",
            rollbackError
          );
        }
      }

      console.error(
        "create-bank-transfer error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to create the pending bank-transfer intent.",
      });

    } finally {
      client.release();
    }
  }
);
/*
  STEP 5 — CANCEL PENDING BANK-TRANSFER INTENT

  This only cancels an internal pending intent record.
  It does not call Plaid, Dwolla, or any bank.
  It cannot cancel a completed, submitted, settled,
  returned, or cash-moved transfer.
*/
app.post(
  "/cancel-bank-transfer",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const transferId = String(
        req.body?.transfer_id ||
        req.body?.transferId ||
        ""
      ).trim();

      if (!transferId) {
        return res.status(400).json({
          error: "A transfer_id is required."
        });
      }

      const result = await pool.query(
        `
        update public.bank_account_transfers
        set transfer_status = 'cancelled'

        where id = $1
          and tracker_id = $2
          and created_by = $3
          and transfer_mode = 'provider_intent'
          and transfer_status = 'pending'
          and coalesce(cash_moved, false) = false

        returning
          id,
          transfer_mode,
          transfer_status,
          cash_moved,
          amount,
          transfer_date,
          notes,
          requested_at
        `,
        [
          transferId,
          req.authenticatedTrackerId,
          req.authenticatedUserId
        ]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          error:
            "No eligible pending transfer intent was found. " +
            "Only your own pending, no-money-moved intents " +
            "may be cancelled."
        });
      }

      const transfer = result.rows[0];

      console.log(
        "BANK-TRANSFER-INTENT cancelled:",
        {
          transfer_id: transfer.id,
          tracker_id: req.authenticatedTrackerId,
          cancelled_by: req.authenticatedUserId
        }
      );

      return res.json({
        success: true,
        transfer,
        message:
          "Pending transfer intent cancelled. No money moved."
      });

    } catch (error) {
      console.error(
        "cancel-bank-transfer error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to cancel the pending transfer intent."
      });
    }
  }
);
/*
  PAYMENT-TO-EXPENSE ALLOCATION PREVIEW

  Returns a reviewable oldest-first allocation suggestion for one
  completed card payment. This endpoint does not insert allocations,
  modify expenses, remove queue records, or move money.
*/
app.post(
  "/preview-payment-expense-allocations",
  requireVerifiedTrackerMember,
  async (req, res) => {
    try {
      const paymentEntryId = String(
        req.body?.payment_entry_id || ""
      ).trim();

      if (!paymentEntryId) {
        return res.status(400).json({
          error: "payment_entry_id is required."
        });
      }

      const trackerId =
        req.authenticatedTrackerId;

      const authenticatedUserId =
        req.authenticatedUserId;

      /*
        Confirm the payment belongs to the authenticated user's
        current tracker and has actually been completed.
      */
      const { rows: paymentRows } =
        await pool.query(
          `
          select
            id,
            tracker_id,
            card_id,
            merchant,
            amount,
            entry_date,
            cash_moved,
            is_planned_payment

          from public.entries

          where id = $1
            and tracker_id = $2
            and entry_type = 'payment'

          limit 1
          `,
          [
            paymentEntryId,
            trackerId
          ]
        );

      const payment = paymentRows[0];

      if (!payment) {
        return res.status(404).json({
          error:
            "The selected payment was not found in this tracker."
        });
      }

      if (payment.cash_moved !== true) {
        return res.status(400).json({
          error:
            "Only a completed payment can be applied to expenses."
        });
      }

      if (payment.is_planned_payment === true) {
        return res.status(400).json({
          error:
            "A planned payment cannot be applied to expenses."
        });
      }

      if (!payment.card_id) {
        return res.status(400).json({
          error:
            "The completed payment is not associated with a credit card."
        });
      }

      const paymentAmountInCents = Math.round(
        Number(payment.amount || 0) * 100
      );

      if (paymentAmountInCents <= 0) {
        return res.status(400).json({
          error:
            "The completed payment amount must be greater than zero."
        });
      }

      /*
        Preserve previously confirmed allocations for this payment.
        A later review only suggests allocations from the remaining,
        not-yet-allocated amount.
      */
      const { rows: paymentAllocationRows } =
        await pool.query(
          `
          select
            coalesce(
              sum(allocated_amount),
              0
            ) as already_allocated_amount

          from public.payment_expense_allocations

          where tracker_id = $1
            and payment_entry_id = $2
          `,
          [
            trackerId,
            payment.id
          ]
        );

      const alreadyAllocatedInCents = Math.round(
        Number(
          paymentAllocationRows[0]
            ?.already_allocated_amount || 0
        ) * 100
      );

      const availablePaymentInCents = Math.max(
        0,
        paymentAmountInCents -
        alreadyAllocatedInCents
      );

      /*
        Eligible expenses:
        - same tracker and same credit card as the payment;
        - expense date is on or before the payment date;
        - not an automatic late fee;
        - not already marked fully covered;
        - ordered oldest first for the suggested FIFO allocation.
      */
      const { rows: expenseRows } =
        await pool.query(
          `
          select
            expense.id,
            expense.merchant,
            expense.amount,
            expense.entry_date,
            expense.created_at,
            expense.cash_moved,

            coalesce(
              completed_transfer_funding.funded_amount,
              0
            ) as completed_transfer_funded_amount,

            coalesce(
              payment_funding.funded_amount,
              0
            ) as payment_funded_amount,

            coalesce(
              queue_status.is_queued,
              false
            ) as is_queued_for_daily_funding

          from public.entries as expense

          left join lateral (
            select
              coalesce(
                sum(transfer.amount),
                0
              ) as funded_amount

            from public.bank_account_transfers
              as transfer

            where transfer.expense_entry_id =
                  expense.id

              and (
                (
                  transfer.transfer_mode =
                    'manual_recorded'

                  and coalesce(
                    transfer.cash_moved,
                    false
                  ) = true
                )

                or (
                  transfer.transfer_mode =
                    'plaid_live'

                  and lower(
                    coalesce(
                      transfer.transfer_status,
                      ''
                    )
                  ) = 'settled'
                )

                or (
                  transfer.transfer_mode is null

                  and coalesce(
                    transfer.cash_moved,
                    false
                  ) = true
                )
              )
          ) as completed_transfer_funding
            on true

          left join lateral (
            select
              coalesce(
                sum(allocation.allocated_amount),
                0
              ) as funded_amount

            from public.payment_expense_allocations
              as allocation

            where allocation.tracker_id =
                  expense.tracker_id

              and allocation.expense_entry_id =
                  expense.id
          ) as payment_funding
            on true

          left join lateral (
            select true as is_queued

            from public.expense_funding_queue
              as queue

            where queue.tracker_id =
                  expense.tracker_id

              and queue.expense_entry_id =
                  expense.id

              and queue.active = true

            limit 1
          ) as queue_status
            on true

          where expense.tracker_id = $1
            and expense.card_id = $2
            and expense.entry_type = 'expense'
            and expense.entry_date <= $3
            and coalesce(
              expense.is_auto_late_fee,
              false
            ) = false
            and coalesce(
              expense.cash_moved,
              false
            ) = false

          order by
            expense.entry_date asc,
            expense.created_at asc,
            expense.id asc
          `,
          [
            trackerId,
            payment.card_id,
            payment.entry_date
          ]
        );

      let unallocatedCents =
        availablePaymentInCents;

      const suggestedAllocations = [];

      for (const expense of expenseRows) {
        if (unallocatedCents <= 0) {
          break;
        }

        const expenseAmountInCents = Math.round(
          Number(expense.amount || 0) * 100
        );

        const completedTransferFundingInCents =
          Math.round(
            Number(
              expense.completed_transfer_funded_amount ||
              0
            ) * 100
          );

        const paymentFundingInCents = Math.round(
          Number(
            expense.payment_funded_amount || 0
          ) * 100
        );

        const alreadyFundedInCents = Math.min(
          expenseAmountInCents,
          completedTransferFundingInCents +
          paymentFundingInCents
        );

        const remainingExpenseInCents = Math.max(
          0,
          expenseAmountInCents -
          alreadyFundedInCents
        );

        if (remainingExpenseInCents <= 0) {
          continue;
        }

        const suggestedAmountInCents = Math.min(
          unallocatedCents,
          remainingExpenseInCents
        );

        suggestedAllocations.push({
          expense_entry_id:
            expense.id,

          merchant:
            expense.merchant || "Expense",

          entry_date:
            expense.entry_date,

          expense_amount:
            expenseAmountInCents / 100,

          already_funded_amount:
            alreadyFundedInCents / 100,

          remaining_amount:
            remainingExpenseInCents / 100,

          suggested_amount:
            suggestedAmountInCents / 100,

          will_be_fully_funded:
            suggestedAmountInCents ===
            remainingExpenseInCents,

          is_queued_for_daily_funding:
            expense.is_queued_for_daily_funding ===
            true
        });

        unallocatedCents -=
          suggestedAmountInCents;
      }

      const suggestedTotalInCents =
        availablePaymentInCents -
        unallocatedCents;

      return res.json({
        success: true,

        payment: {
          id:
            payment.id,

          merchant:
            payment.merchant || "Payment",

          card_id:
            payment.card_id,

          entry_date:
            payment.entry_date,

          payment_amount:
            paymentAmountInCents / 100,

          already_allocated_amount:
            alreadyAllocatedInCents / 100,

          available_to_allocate_amount:
            availablePaymentInCents / 100
        },

        suggested_allocations:
          suggestedAllocations,

        suggested_total:
          suggestedTotalInCents / 100,

        unallocated_payment_amount:
          unallocatedCents / 100,

        allocation_method:
          "oldest_outstanding_expenses_first",

        generated_for_user_id:
          authenticatedUserId
      });

    } catch (error) {
      console.error(
        "preview-payment-expense-allocations error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to prepare the payment allocation preview."
      });
    }
  }
);
/*
  PAYMENT-TO-EXPENSE ALLOCATION APPLY

  Saves user-confirmed allocations for a completed payment.

  Safeguards:
  - payment must be completed and belong to the current tracker;
  - every expense must be on the same card as the payment;
  - every expense must be dated on or before the payment;
  - automatic late fees cannot be allocated;
  - payment allocations cannot exceed the completed payment amount;
  - expense allocations cannot exceed each expense's remaining amount;
  - Daily Funding queue records are deactivated only when an expense
    becomes fully funded;
  - no bank transfer, Dwolla request, or real-money movement occurs.
*/
app.post(
  "/apply-payment-expense-allocations",
  requireVerifiedTrackerMember,
  async (req, res) => {
    const paymentEntryId = String(
      req.body?.payment_entry_id || ""
    ).trim();

    const requestedAllocations = Array.isArray(
      req.body?.allocations
    )
      ? req.body.allocations
      : [];

    if (!paymentEntryId) {
      return res.status(400).json({
        error: "payment_entry_id is required."
      });
    }

    if (!requestedAllocations.length) {
      return res.status(400).json({
        error:
          "Select at least one expense allocation to apply."
      });
    }

    /*
      Require positive dollar values with no more than two decimal
      places before converting to integer cents.
    */
    function allocationCents(value) {
      const normalized = String(
        value ?? ""
      ).trim();

      if (
        !/^\d+(?:\.\d{1,2})?$/.test(
          normalized
        )
      ) {
        return null;
      }

      const cents = Math.round(
        Number(normalized) * 100
      );

      return cents > 0
        ? cents
        : null;
    }

    const normalizedAllocations = [];
    const expenseIds = new Set();

    for (const allocation of requestedAllocations) {
      const expenseEntryId = String(
        allocation?.expense_entry_id || ""
      ).trim();

      const amountInCents = allocationCents(
        allocation?.allocated_amount
      );

      if (!expenseEntryId || amountInCents === null) {
        return res.status(400).json({
          error:
            "Each allocation requires an expense ID and a positive amount with no more than two decimal places."
        });
      }

      if (expenseIds.has(expenseEntryId)) {
        return res.status(400).json({
          error:
            "Each expense may appear only once in an allocation request."
        });
      }

      expenseIds.add(expenseEntryId);

      normalizedAllocations.push({
        expenseEntryId,
        amountInCents
      });
    }

    const trackerId =
      req.authenticatedTrackerId;

    const authenticatedUserId =
      req.authenticatedUserId;

    const client = await pool.connect();
    let transactionStarted = false;

    try {
      /*
        Serializable prevents concurrent allocation requests from
        successfully over-allocating one payment or expense.
      */
      await client.query(
        "BEGIN ISOLATION LEVEL SERIALIZABLE"
      );

      transactionStarted = true;

      const { rows: paymentRows } =
        await client.query(
          `
          select
            id,
            tracker_id,
            card_id,
            merchant,
            amount,
            entry_date,
            cash_moved,
            is_planned_payment

          from public.entries

          where id = $1
            and tracker_id = $2
            and entry_type = 'payment'

          limit 1
          for update
          `,
          [
            paymentEntryId,
            trackerId
          ]
        );

      const payment = paymentRows[0];

      if (!payment) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(404).json({
          error:
            "The selected payment was not found in this tracker."
        });
      }

      if (
        payment.cash_moved !== true ||
        payment.is_planned_payment === true
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "Only a completed, non-planned payment can be applied to expenses."
        });
      }

      const paymentAmountInCents = Math.round(
        Number(payment.amount || 0) * 100
      );

      if (
        !payment.card_id ||
        paymentAmountInCents <= 0
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "The selected payment has an invalid card or amount."
        });
      }

      /*
        Lock this payment's existing allocation rows before totaling
        them. A later Apply action may use the payment's remaining
        unallocated amount.
      */
      const { rows: paymentAllocationRows } =
        await client.query(
          `
          select
            id,
            allocated_amount

          from public.payment_expense_allocations

          where tracker_id = $1
            and payment_entry_id = $2

          for update
          `,
          [
            trackerId,
            payment.id
          ]
        );

      const alreadyAllocatedInCents =
        paymentAllocationRows.reduce(
          (total, row) =>
            total +
            Math.round(
              Number(
                row.allocated_amount || 0
              ) * 100
            ),
          0
        );

      const requestedTotalInCents =
        normalizedAllocations.reduce(
          (total, allocation) =>
            total + allocation.amountInCents,
          0
        );

      const availablePaymentInCents = Math.max(
        0,
        paymentAmountInCents -
        alreadyAllocatedInCents
      );

      if (
        requestedTotalInCents >
        availablePaymentInCents
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "The selected allocations exceed the payment amount still available to allocate."
        });
      }

      const savedAllocations = [];

      for (const allocation of normalizedAllocations) {
        const { rows: expenseRows } =
          await client.query(
            `
            select
              id,
              tracker_id,
              card_id,
              merchant,
              amount,
              entry_date,
              cash_moved,
              is_auto_late_fee

            from public.entries

            where id = $1
              and tracker_id = $2
              and entry_type = 'expense'

            limit 1
            for update
            `,
            [
              allocation.expenseEntryId,
              trackerId
            ]
          );

        const expense = expenseRows[0];

        if (!expense) {
          throw new Error(
            "One selected expense was not found in this tracker."
          );
        }

        if (expense.card_id !== payment.card_id) {
          throw new Error(
            "Every selected expense must belong to the same credit card as the payment."
          );
        }

              const expenseDateKey =
          expense.entry_date instanceof Date
            ? expense.entry_date
                .toISOString()
                .slice(0, 10)
            : String(
                expense.entry_date || ""
              )
                .slice(0, 10);

        const paymentDateKey =
          payment.entry_date instanceof Date
            ? payment.entry_date
                .toISOString()
                .slice(0, 10)
            : String(
                payment.entry_date || ""
              )
                .slice(0, 10);

        if (
          !expenseDateKey ||
          !paymentDateKey ||
          expenseDateKey > paymentDateKey
        ) {
          throw new Error(
            "A payment cannot be applied to an expense dated after the payment."
          );
        }
        if (expense.is_auto_late_fee === true) {
          throw new Error(
            "Automatic late-fee entries cannot be paid through expense allocation."
          );
        }

        if (expense.cash_moved === true) {
          throw new Error(
            `"${expense.merchant}" is already marked fully covered.`
          );
        }

        /*
          Lock the existing allocation rows for this expense before
          calculating its remaining funding amount.
        */
        const { rows: existingExpenseAllocationRows } =
          await client.query(
            `
            select
              id,
              allocated_amount

            from public.payment_expense_allocations

            where tracker_id = $1
              and expense_entry_id = $2

            for update
            `,
            [
              trackerId,
              expense.id
            ]
          );

        const existingPaymentFundingInCents =
          existingExpenseAllocationRows.reduce(
            (total, row) =>
              total +
              Math.round(
                Number(
                  row.allocated_amount || 0
                ) * 100
              ),
            0
          );

        const { rows: transferFundingRows } =
          await client.query(
            `
            select
              coalesce(
                sum(transfer.amount),
                0
              ) as funded_amount

            from public.bank_account_transfers
              as transfer

            where transfer.expense_entry_id = $1

              and (
                (
                  transfer.transfer_mode =
                    'manual_recorded'

                  and coalesce(
                    transfer.cash_moved,
                    false
                  ) = true
                )

                or (
                  transfer.transfer_mode =
                    'plaid_live'

                  and lower(
                    coalesce(
                      transfer.transfer_status,
                      ''
                    )
                  ) = 'settled'
                )

                or (
                  transfer.transfer_mode is null

                  and coalesce(
                    transfer.cash_moved,
                    false
                  ) = true
                )
              )
            `,
            [
              expense.id
            ]
          );

        const completedTransferFundingInCents =
          Math.round(
            Number(
              transferFundingRows[0]
                ?.funded_amount || 0
            ) * 100
          );

        const expenseAmountInCents = Math.round(
          Number(expense.amount || 0) * 100
        );

        const alreadyFundedInCents = Math.min(
          expenseAmountInCents,
          completedTransferFundingInCents +
          existingPaymentFundingInCents
        );

        const remainingExpenseInCents = Math.max(
          0,
          expenseAmountInCents -
          alreadyFundedInCents
        );

        if (
          allocation.amountInCents >
          remainingExpenseInCents
        ) {
          throw new Error(
            `"${expense.merchant}" can receive no more than ${
              (remainingExpenseInCents / 100)
                .toFixed(2)
            } from this payment.`
          );
        }

        /*
          Each payment/expense pair remains one ledger row. A later
          allocation to the same pair adds to that allocation instead
          of creating a duplicate row.
        */
        const { rows: savedRows } =
          await client.query(
            `
            insert into public.payment_expense_allocations (
              tracker_id,
              payment_entry_id,
              expense_entry_id,
              allocated_amount,
              created_by,
              allocated_at,
              updated_at
            )
            values (
              $1, $2, $3, $4, $5,
              now(), now()
            )
            on conflict (
              payment_entry_id,
              expense_entry_id
            )
            do update set
              allocated_amount =
                public.payment_expense_allocations
                  .allocated_amount +
                excluded.allocated_amount,
              updated_at = now()

            returning
              id,
              expense_entry_id,
              allocated_amount,
              allocated_at
            `,
            [
              trackerId,
              payment.id,
              expense.id,
              allocation.amountInCents / 100,
              authenticatedUserId
            ]
          );

        const totalFundedAfterAllocationInCents =
          alreadyFundedInCents +
          allocation.amountInCents;

        const nowFullyFunded =
          totalFundedAfterAllocationInCents >=
          expenseAmountInCents;

        /*
          A completed expense must not remain eligible for a future
          11:45 PM Daily Funding Transfer Preview.
        */
        if (nowFullyFunded) {
          await client.query(
            `
            update public.expense_funding_queue
            set active = false

            where tracker_id = $1
              and expense_entry_id = $2
              and active = true
            `,
            [
              trackerId,
              expense.id
            ]
          );
        }

        savedAllocations.push({
          id:
            savedRows[0]?.id || null,

          expense_entry_id:
            expense.id,

          merchant:
            expense.merchant || "Expense",

          applied_amount:
            allocation.amountInCents / 100,

          remaining_after_allocation:
            Math.max(
              0,
              expenseAmountInCents -
              totalFundedAfterAllocationInCents
            ) / 100,

          fully_funded:
            nowFullyFunded
        });
      }

      await client.query("COMMIT");
      transactionStarted = false;

      console.log(
        "PAYMENT-EXPENSE-ALLOCATIONS applied:",
        {
          tracker_id: trackerId,
          payment_entry_id: payment.id,
          allocation_count:
            savedAllocations.length,
          applied_by:
            authenticatedUserId
        }
      );

      return res.json({
        success: true,

        payment_entry_id:
          payment.id,

        payment_amount:
          paymentAmountInCents / 100,

        previously_allocated_amount:
          alreadyAllocatedInCents / 100,

        newly_applied_amount:
          requestedTotalInCents / 100,

        remaining_unallocated_payment_amount:
          (
            availablePaymentInCents -
            requestedTotalInCents
          ) / 100,

        allocations:
          savedAllocations
      });

    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error(
            "Payment allocation rollback error:",
            rollbackError
          );
        }
      }

      console.error(
        "apply-payment-expense-allocations error:",
        error
      );

      return res.status(500).json({
        error:
          error?.message ||
          "Unable to apply the payment allocations."
      });

    } finally {
      client.release();
    }
  }
);
/*
  DELETE PAYMENT WITH ALLOCATION REVERSAL

  Deletes one tracker payment and any confirmed payment-to-expense
  allocation records attached to it.

  This changes tracker records only. It never reverses a bank payment,
  submits a transfer, contacts a card issuer, or moves real money.
*/
app.post(
  "/delete-payment-with-allocations",
  requireVerifiedTrackerMember,
  async (req, res) => {
    const paymentEntryId = String(
      req.body?.payment_entry_id || ""
    ).trim();

    if (!paymentEntryId) {
      return res.status(400).json({
        error: "payment_entry_id is required."
      });
    }

    const trackerId =
      req.authenticatedTrackerId;

    const client = await pool.connect();
    let transactionStarted = false;

    try {
      await client.query("BEGIN");
      transactionStarted = true;

      /*
        Lock the payment so it cannot be edited or deleted by another
        active session while its allocation records are being removed.
      */
      const { rows: paymentRows } =
        await client.query(
          `
          select
            id,
            merchant,
            amount,
            entry_date,
            card_id

          from public.entries

          where id = $1
            and tracker_id = $2
            and entry_type = 'payment'

          limit 1
          for update
          `,
          [
            paymentEntryId,
            trackerId
          ]
        );

      const payment = paymentRows[0];

      if (!payment) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(404).json({
          error:
            "The selected payment was not found in this tracker."
        });
      }

      /*
        Lock and summarize the payment allocations before deleting
        them. The summary is returned for confirmation/audit display.
      */
      const { rows: allocationRows } =
        await client.query(
          `
          select
            allocation.id,
            allocation.expense_entry_id,
            allocation.allocated_amount,
            expense.merchant as expense_merchant

          from public.payment_expense_allocations
            as allocation

          left join public.entries as expense
            on expense.id =
               allocation.expense_entry_id

          where allocation.tracker_id = $1
            and allocation.payment_entry_id = $2

          for update of allocation
          `,
          [
            trackerId,
            payment.id
          ]
        );

      const reversedAllocationAmount =
        allocationRows.reduce(
          (total, allocation) =>
            total +
            Number(
              allocation.allocated_amount || 0
            ),
          0
        );

      /*
        Delete allocations first because the allocation table uses
        foreign-key restrictions to protect audit relationships.
      */
      await client.query(
        `
        delete from public.payment_expense_allocations

        where tracker_id = $1
          and payment_entry_id = $2
        `,
        [
          trackerId,
          payment.id
        ]
      );

      const deletePaymentResult =
        await client.query(
          `
          delete from public.entries

          where id = $1
            and tracker_id = $2
            and entry_type = 'payment'

          returning
            id,
            merchant,
            amount,
            entry_date,
            card_id
          `,
          [
            payment.id,
            trackerId
          ]
        );

      if (!deletePaymentResult.rowCount) {
        throw new Error(
          "The payment could not be deleted."
        );
      }

      await client.query("COMMIT");
      transactionStarted = false;

      console.log(
        "PAYMENT deleted with allocations reversed:",
        {
          tracker_id: trackerId,
          payment_entry_id: payment.id,
          allocation_count:
            allocationRows.length,
          reversed_allocation_amount:
            reversedAllocationAmount
        }
      );

      return res.json({
        success: true,

        deleted_payment:
          deletePaymentResult.rows[0],

        reversed_allocation_count:
          allocationRows.length,

        reversed_allocation_amount:
          reversedAllocationAmount,

        reversed_allocations:
          allocationRows.map(allocation => ({
            expense_entry_id:
              allocation.expense_entry_id,

            merchant:
              allocation.expense_merchant ||
              "Expense",

            allocated_amount:
              Number(
                allocation.allocated_amount || 0
              )
          }))
      });

    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error(
            "Payment deletion rollback error:",
            rollbackError
          );
        }
      }

      console.error(
        "delete-payment-with-allocations error:",
        error
      );

      return res.status(500).json({
        error:
          error?.message ||
          "Unable to delete the payment."
      });

    } finally {
      client.release();
    }
  }
);
function getTimeZoneParts(date, timezone) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);

  const values = {};

  parts.forEach(part => {
    if (part.type !== "literal") {
      values[part.type] = part.value;
    }
  });

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function shiftCalendarDate(dateParts, daysToShift) {
  const date = new Date(
    Date.UTC(
      dateParts.year,
      dateParts.month - 1,
      dateParts.day + daysToShift
    )
  );

  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function getDaysInMonth(year, month) {
  return new Date(
    Date.UTC(year, month, 0)
  ).getUTCDate();
}

function formatDateKey(dateParts) {
  return [
    String(dateParts.year).padStart(4, "0"),
    String(dateParts.month).padStart(2, "0"),
    String(dateParts.day).padStart(2, "0"),
  ].join("-");
}

function compareCalendarDates(left, right) {
  const leftKey = formatDateKey(left);
  const rightKey = formatDateKey(right);

  if (leftKey < rightKey) return -1;
  if (leftKey > rightKey) return 1;

  return 0;
}

function formatAlertDate(dateParts) {
  const date = new Date(
    Date.UTC(
      dateParts.year,
      dateParts.month - 1,
      dateParts.day
    )
  );

  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function formatEmailMoney(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(value || 0));
}
/*
  Digest times use 24-hour HH:MM values and are intentionally limited
  to 15-minute intervals. The scheduler runs repeatedly so it has
multiple chances to reach each selected delivery-time window.
*/
function normalizeDailyActivityDigestTime(value) {
  const timeValue = String(
    value || ""
  ).trim();

  /*
    PostgreSQL time values may arrive as HH:MM:SS, while the
    frontend stores and displays HH:MM. Accept both formats.
  */
  const match = timeValue.match(
    /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/
  );

  if (!match) {
    return "19:00";
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (minute % 15 !== 0) {
    return "19:00";
  }

  return `${
    String(hour).padStart(2, "0")
  }:${
    String(minute).padStart(2, "0")
  }`;
}
/*
  Allows a digest to run shortly after the recipient's selected local
  evening delivery time.

  GitHub Actions checks every 15 minutes. A 30-minute window provides
  a backup opportunity if one scheduled run starts late or fails.

  Example:
  - A 19:15 selection is eligible from 19:15 through 19:44.
  - The delivery table still permits only one sent digest for that
    tracker, recipient, and recipient-local calendar date.
*/
function isDailyActivityDigestDue(
  localNow,
  selectedTime
) {
  const [
    selectedHour,
    selectedMinute
  ] = normalizeDailyActivityDigestTime(
    selectedTime
  )
    .split(":")
    .map(Number);

  const currentMinutes =
    (localNow.hour * 60) +
    localNow.minute;

  const selectedMinutes =
    (selectedHour * 60) +
    selectedMinute;

  /*
    Do not roll a late-evening digest into the next local calendar day.
    For example, a 23:45 selection remains eligible only until 23:59.
  */
  const finalEligibleMinute = Math.min(
    selectedMinutes + 29,
    (24 * 60) - 1
  );

  return (
    currentMinutes >= selectedMinutes &&
    currentMinutes <= finalEligibleMinute
  );
}
 
function dailyDigestFundingStatus(purchase) {
  const expenseAmount = Number(
    purchase.amount || 0
  );

  const fundedAmount = Number(
    purchase.funded_amount || 0
  );

  /*
    Existing historical expenses may have cash_moved=true without
    linked transfer records. Preserve that established meaning.
  */
  if (
    expenseAmount > 0 &&
    fundedAmount >= expenseAmount
  ) {
    return "Fully covered";
  }

  if (fundedAmount > 0) {
    return "Partially funded";
  }

  if (purchase.cash_moved === true) {
    return "Fully covered";
  }

  return "Needs funding";
}

function dailyDigestPurchaseRowsHtml(
  purchases
) {
  return purchases.map(purchase => `
    <tr>
      <td style="
        padding:10px 8px;
        border-bottom:1px solid #e5e7eb;
      ">
        <strong>
          ${escapeEmailHtml(
            purchase.merchant ||
            "Expense"
          )}
        </strong><br>

        <span style="
          color:#64748b;
          font-size:13px;
        ">
          ${escapeEmailHtml(
            purchase.card_name ||
            "Unknown Card"
          )}
          ·
          ${escapeEmailHtml(
            purchase.entry_date ||
            ""
          )}
          <br>
          Added by:
          ${escapeEmailHtml(
            purchase.creator_name ||
            "Tracker Member"
          )}
        </span>
      </td>

      <td style="
        padding:10px 8px;
        border-bottom:1px solid #e5e7eb;
        text-align:right;
        white-space:nowrap;
        font-weight:700;
      ">
        ${formatEmailMoney(
          purchase.amount
        )}
      </td>

      <td style="
        padding:10px 8px;
        border-bottom:1px solid #e5e7eb;
        text-align:right;
        white-space:nowrap;
      ">
        ${escapeEmailHtml(
          dailyDigestFundingStatus(
            purchase
          )
        )}
      </td>
    </tr>
  `).join("");
}

function dailyDigestPurchaseLines(
  purchases
) {
  return purchases.map(purchase =>
    [
  purchase.merchant || "Expense",
  `Added by: ${
    purchase.creator_name ||
    "Tracker Member"
  }`,
  `Card: ${purchase.card_name || "Unknown Card"}`,
  `Amount: ${formatEmailMoney(purchase.amount)}`,
  `Funding: ${dailyDigestFundingStatus(purchase)}`
].join(" — ")
  ).join("\n");
}
function getPaymentCycleDates(localNow, dueDay) {
  const normalizedDueDay = Math.max(
    1,
    Number(dueDay || 1)
  );

  const dueDate = {
    year: localNow.year,
    month: localNow.month,

    day: Math.min(
      normalizedDueDay,
      getDaysInMonth(
        localNow.year,
        localNow.month
      )
    )
  };

  const previousMonth =
    dueDate.month === 1
      ? 12
      : dueDate.month - 1;

  const previousYear =
    dueDate.month === 1
      ? dueDate.year - 1
      : dueDate.year;

  const previousDueDate = {
    year: previousYear,
    month: previousMonth,

    day: Math.min(
      normalizedDueDay,
      getDaysInMonth(
        previousYear,
        previousMonth
      )
    )
  };

  return {
    dueDate,
    previousDueDate,

    trackerDeadline: shiftCalendarDate(
      dueDate,
      -3
    ),

    finalReminderDate: shiftCalendarDate(
      dueDate,
      -1
    )
  };
}

async function writeNotificationLog({
  trackerId,
  cardId,
  userId,
  dueDate,
  alertType,
  amountDue,
  recipientEmail,
  deliveryStatus,
  providerMessageId = null,
  errorMessage = null,
}) {
  await pool.query(
    `
    insert into public.minimum_payment_notifications (
      tracker_id,
      card_id,
      user_id,
      due_date,
      alert_type,
      amount_due,
      recipient_email,
      sent_at,
      delivery_status,
      provider_message_id,
      error_message
    )
    values (
      $1, $2, $3, $4, $5, $6, $7,
      case when $8 = 'sent' then now() else null end,
      $8, $9, $10
    )
    on conflict (
      tracker_id,
      card_id,
      user_id,
      due_date,
      alert_type
    )
    do update set
      amount_due = excluded.amount_due,
      recipient_email = excluded.recipient_email,
      sent_at = case
        when excluded.delivery_status = 'sent'
        then now()
        else public.minimum_payment_notifications.sent_at
      end,
      delivery_status = excluded.delivery_status,
      provider_message_id = excluded.provider_message_id,
      error_message = excluded.error_message
    `,
    [
      trackerId,
      cardId,
      userId,
      dueDate,
      alertType,
      amountDue,
      recipientEmail,
      deliveryStatus,
      providerMessageId,
      errorMessage,
    ]
  );
}

// Protected notification-processing route.
// This will be called later by a Render Cron Job.
app.post('/run-minimum-payment-notifications', async (req, res) => {
  const jobSecret =
    req.headers['x-notification-job-secret'];

  if (
    !jobSecret ||
    jobSecret !== process.env.NOTIFICATION_JOB_SECRET
  ) {
    return res.status(401).json({
      error: 'Unauthorized notification job request',
    });
  }

  if (
!resend ||
!process.env.RESEND_FROM_EMAIL?.trim()
  ) {
    return res.status(503).json({
      error: 'Resend notification configuration is incomplete',
    });
  }

  const now = new Date();

  const summary = {
    processed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    details: [],
  };

  try {
    const { rows: preferences } = await pool.query(
      `
      select
        np.tracker_id,
        np.user_id,
        np.email_address,
        np.timezone,
        c.id as card_id,
c.name as card_name,
c.minimum_payment,
c.due_day,
c.starting_balance
      from public.notification_preferences np
      join public.cards c
        on c.tracker_id = np.tracker_id
      where np.email_enabled = true
        and c.minimum_payment > 0
        and c.due_day is not null
      `
    );

    for (const preference of preferences) {
      summary.processed += 1;
      const { rows: balanceRows } =
        await pool.query(
          `
          select greatest(
            0,
            $3::numeric +
            coalesce(
              sum(
                case
                  when entry.entry_type = 'expense'
                    and not (
                      coalesce(
                        entry.is_auto_late_fee,
                        false
                      )
                      and coalesce(
                        entry.late_fee_canceled,
                        false
                      )
                    )
                  then coalesce(entry.amount, 0)

                  when entry.entry_type = 'payment'
                  then -coalesce(entry.amount, 0)

                  else 0
                end
              ),
              0
            )
          ) as current_balance

          from public.entries as entry

          where entry.tracker_id = $1
            and entry.card_id = $2
          `,
          [
            preference.tracker_id,
            preference.card_id,
            Number(preference.starting_balance || 0),
          ]
        );

      const currentBalance = Number(
        balanceRows[0]?.current_balance || 0
      );

      if (currentBalance <= 0) {
        summary.skipped += 1;

        summary.details.push({
          card: preference.card_name,
          status: "skipped",
          reason: "No card balance due",
        });

        continue;
      }
      const timezone =
        preference.timezone || "UTC";

      const localNow = getTimeZoneParts(
        now,
        timezone
      );

      const cycle = getPaymentCycleDates(
        localNow,
        preference.due_day
      );

      const dueDateKey = formatDateKey(
        cycle.dueDate
      );

      const previousDueDateKey = formatDateKey(
        cycle.previousDueDate
      );

      const { rows: paymentRows } = await pool.query(
        `
        select amount
        from public.entries
        where tracker_id = $1
          and card_id = $2
          and entry_type = 'payment'
          and entry_date >= $3
          and entry_date <= $4
        `,
        [
          preference.tracker_id,
          preference.card_id,
          previousDueDateKey,
          dueDateKey,
        ]
      );

      const paymentsRecorded = paymentRows.reduce(
        (sum, row) => sum + Number(row.amount || 0),
        0
      );

      const amountDue = Math.max(
        0,
        Number(preference.minimum_payment || 0) -
        paymentsRecorded
      );

      if (amountDue <= 0) {
        summary.skipped += 1;
        continue;
      }
const { rows: canceledLateFeeRows } =
  await pool.query(
    `
    select id
    from public.entries
    where tracker_id = $1
      and card_id = $2
      and is_auto_late_fee = true
      and late_fee_due_date = $3
      and late_fee_canceled = true
    limit 1
    `,
    [
      preference.tracker_id,
      preference.card_id,
      dueDateKey,
    ]
  );

if (canceledLateFeeRows.length) {
  summary.skipped += 1;

  summary.details.push({
    card: preference.card_name,
    status: "skipped",
    reason:
      "Late fee canceled for this payment cycle",
  });

  continue;
}
      const localDate = {
        year: localNow.year,
        month: localNow.month,
        day: localNow.day,
      };

      const redConditionReached =
        compareCalendarDates(
          localDate,
          cycle.trackerDeadline
        ) >= 0;

      const finalReminderWindow =
        compareCalendarDates(
          localDate,
          cycle.finalReminderDate
        ) === 0 &&
        localNow.hour === 8 &&
        localNow.minute < 30;

      let alertType = null;
      let subject = null;
      let heading = null;
      let message = null;

      if (redConditionReached) {
        alertType = 'red_condition';

        subject =
          `Payment Required — ${preference.card_name}`;

        heading =
          'Minimum Payment Required';

                message =
          `A minimum payment of ${formatEmailMoney(amountDue)} ` +
          `is due by ${formatAlertDate(cycle.dueDate)}.`;
      }

      if (finalReminderWindow) {
        alertType = 'final_8am_reminder';

        subject =
          `Final Payment Reminder — ${preference.card_name}`;

        heading =
          'Payment Due Tomorrow';

        message =
          `A minimum payment of ${formatEmailMoney(amountDue)} ` +
          `remains due before the card due date of ` +
          `${formatAlertDate(cycle.dueDate)}.`;
      }

      if (!alertType) {
        summary.skipped += 1;
        continue;
      }

      const { rows: existingNotifications } =
        await pool.query(
          `
          select id, delivery_status
          from public.minimum_payment_notifications
          where tracker_id = $1
            and card_id = $2
            and user_id = $3
            and due_date = $4
            and alert_type = $5
          limit 1
          `,
          [
            preference.tracker_id,
            preference.card_id,
            preference.user_id,
            dueDateKey,
            alertType,
          ]
        );

      if (
        existingNotifications.length &&
        existingNotifications[0].delivery_status === 'sent'
      ) {
        summary.skipped += 1;
        continue;
      }

      try {
        const { data, error } = await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL,
          to: [preference.email_address],
          subject,
          html: `
            <h2>${heading}</h2>
            <p>${message}</p>
            <p><b>Card:</b> ${preference.card_name}</p>
            
            <p>
              Please verify the payment amount and due date
              against the card issuer statement.
            </p>
          `,
        });

        if (error) {
          throw new Error(
            error.message ||
            'Resend did not send the notification'
          );
        }

        await writeNotificationLog({
          trackerId: preference.tracker_id,
          cardId: preference.card_id,
          userId: preference.user_id,
          dueDate: dueDateKey,
          alertType,
          amountDue,
          recipientEmail: preference.email_address,
          deliveryStatus: 'sent',
          providerMessageId: data?.id || null,
        });

        summary.sent += 1;

        summary.details.push({
          card: preference.card_name,
          alert_type: alertType,
          status: 'sent',
        });

      } catch (emailError) {
        await writeNotificationLog({
          trackerId: preference.tracker_id,
          cardId: preference.card_id,
          userId: preference.user_id,
          dueDate: dueDateKey,
          alertType,
          amountDue,
          recipientEmail: preference.email_address,
          deliveryStatus: 'failed',
          errorMessage:
            emailError.message || String(emailError),
        });

        summary.failed += 1;

        summary.details.push({
          card: preference.card_name,
          alert_type: alertType,
          status: 'failed',
          error:
            emailError.message || String(emailError),
        });
      }
    }

    return res.json({
      success: true,
      summary,
    });

  } catch (error) {
    console.error(
      'run-minimum-payment-notifications error:',
      error
    );

    return res.status(500).json({
      error:
        'Failed to process minimum-payment notifications',
      details: error.message || String(error),
    });
  }
});
/*
  DAILY SHARED-TRACKER ACTIVITY DIGEST

  The scheduler may call this endpoint repeatedly, such as every
  15 minutes. The server sends a digest only during each recipient's
  selected local delivery-time window.

  tracker_activity_digest_deliveries prevents duplicate sends for
  the same tracker, recipient, and recipient-local calendar date.
*/
app.post(
  "/run-daily-tracker-activity-digests",
  async (req, res) => {
    const jobSecret =
      req.headers[
        "x-daily-activity-digest-job-secret"
      ];

    if (
      !jobSecret ||
      jobSecret !==
        process.env.DAILY_ACTIVITY_DIGEST_JOB_SECRET
    ) {
      return res.status(401).json({
        error:
          "Unauthorized daily activity digest job request."
      });
    }

    if (
      !resend ||
      !process.env.RESEND_FROM_EMAIL?.trim()
    ) {
      return res.status(503).json({
        error:
          "Daily activity email is not configured."
      });
    }

    const now = new Date();

    const summary = {
      recipients_checked: 0,
      recipients_at_digest_time: 0,
      digests_sent: 0,
      digests_skipped: 0,
      digests_failed: 0,
      details: []
    };

    try {
      /*
        Eligible recipients must:
        - still belong to the tracker;
        - have opted into the daily activity digest; and
        - have a saved email address.
      */
      const { rows: recipients } =
        await pool.query(
          `
select
  preference.tracker_id,
  preference.user_id,
  preference.email_address,
  preference.timezone,

  preference.daily_activity_digest_time

          from public.notification_preferences
            as preference

          join public.tracker_members
            as member
            on member.tracker_id =
                 preference.tracker_id
           and member.user_id =
                 preference.user_id

          where preference.daily_activity_digest_enabled = true
            and nullif(
              trim(preference.email_address),
              ''
            ) is not null
          `
        );

      for (const recipient of recipients) {
        summary.recipients_checked += 1;

        const timezone = String(
          recipient.timezone || "UTC"
        ).trim() || "UTC";

        let localNow;

        try {
          localNow = getTimeZoneParts(
            now,
            timezone
          );
        } catch (timezoneError) {
          summary.digests_failed += 1;

          summary.details.push({
            tracker_id: recipient.tracker_id,
            user_id: recipient.user_id,
            status: "failed",
            error:
              "Saved notification timezone is invalid."
          });

          continue;
        }

        /*
          The scheduler should run every 15–30 minutes. The delivery
          table ensures a recipient receives no more than one digest
          for this tracker and local calendar day.
        */
const selectedDigestTime =
  normalizeDailyActivityDigestTime(
    recipient.daily_activity_digest_time
  );

/*
  Every execution, including a manual workflow run, honors the
  recipient's saved local delivery time.
*/
if (
  !isDailyActivityDigestDue(
    localNow,
    selectedDigestTime
  )
) {
  continue;
}
        summary.recipients_at_digest_time += 1;

        const digestLocalDate =
          formatDateKey({
            year: localNow.year,
            month: localNow.month,
            day: localNow.day
          });

        /*
          Include today's recorded purchases made by other members.
          Cash-funding status uses completed linked transfers when
          available, then falls back to the historical cash_moved flag.
        */
        const { rows: purchases } =
          await pool.query(
            `
            select
              entry.id,
              entry.merchant,
              entry.amount,
              entry.entry_date,
              entry.cash_moved,

              coalesce(
                nullif(
                  trim(creator.display_name),
                  ''
                ),
                'Tracker Member'
              ) as creator_name,

              coalesce(
                card.name,
                'Unknown Card'
              ) as card_name,

              coalesce(
                funding.funded_amount,
                0
              ) as funded_amount

            from public.entries as entry

            left join public.cards as card
              on card.id = entry.card_id
             and card.tracker_id =
                 entry.tracker_id
            left join public.profiles as creator
              on creator.id = entry.created_by
            left join lateral (
              select
                coalesce(
                  sum(transfer.amount),
                  0
                ) as funded_amount

              from public.bank_account_transfers
                as transfer

              where transfer.expense_entry_id =
                    entry.id

                and (
                  (
                    transfer.transfer_mode =
                      'manual_recorded'
                    and coalesce(
                      transfer.cash_moved,
                      false
                    ) = true
                  )

                  or (
                    transfer.transfer_mode =
                      'plaid_live'
                    and lower(
                      coalesce(
                        transfer.transfer_status,
                        ''
                      )
                    ) = 'settled'
                  )

                  or (
                    transfer.transfer_mode is null
                    and coalesce(
                      transfer.cash_moved,
                      false
                    ) = true
                  )
                )
            ) as funding
              on true

            where entry.tracker_id = $1
              and entry.entry_type = 'expense'
              and entry.entry_date = $2
              and entry.created_by is distinct from
                  $3::uuid
              and coalesce(
                entry.is_auto_late_fee,
                false
              ) = false
              and not (
                coalesce(
                  entry.is_auto_late_fee,
                  false
                )
                and coalesce(
                  entry.late_fee_canceled,
                  false
                )
              )

            order by
              entry.created_at asc,
              entry.id asc
            `,
            [
              recipient.tracker_id,
              digestLocalDate,
              recipient.user_id
            ]
          );

        if (!purchases.length) {
          summary.digests_skipped += 1;
          continue;
        }

        const transactionTotal =
          purchases.reduce(
            (total, purchase) =>
              total + Number(
                purchase.amount || 0
              ),
            0
          );

        /*
          Claim the digest before sending. A prior failed delivery may
          be retried; a sent delivery cannot be sent again.
        */
        const claimResult =
          await pool.query(
            `
            insert into
              public.tracker_activity_digest_deliveries (
                tracker_id,
                recipient_user_id,
                digest_local_date,
                digest_timezone,
                transaction_count,
                transaction_total,
                delivery_status,
                last_error,
                updated_at
              )
            values (
              $1, $2, $3, $4, $5, $6,
              'pending', null, now()
            )
            on conflict (
              tracker_id,
              recipient_user_id,
              digest_local_date
            )
            do update set
              digest_timezone =
                excluded.digest_timezone,
              transaction_count =
                excluded.transaction_count,
              transaction_total =
                excluded.transaction_total,
              delivery_status =
                'pending',
              last_error = null,
              updated_at = now()
where public
  .tracker_activity_digest_deliveries
  .delivery_status = 'failed'

  or (
    public
      .tracker_activity_digest_deliveries
      .delivery_status = 'pending'

    and public
      .tracker_activity_digest_deliveries
      .updated_at <
        now() - interval '10 minutes'
  )

            returning
              tracker_id,
              recipient_user_id,
              digest_local_date
            `,
            [
              recipient.tracker_id,
              recipient.user_id,
              digestLocalDate,
              timezone,
              purchases.length,
              transactionTotal
            ]
          );

        /*
          No returned row means this digest was already sent or is
          currently pending from another job invocation.
        */
        if (!claimResult.rowCount) {
          summary.digests_skipped += 1;
          continue;
        }

        try {
          const purchaseRowsHtml =
            dailyDigestPurchaseRowsHtml(
              purchases
            );

          const { data, error } =
            await resend.emails.send({
              from:
                process.env.RESEND_FROM_EMAIL,

              to: [
                recipient.email_address
              ],

              subject:
                "Deadbeat Tracker — Shared Activity Summary",

              html: `
                <div style="
                  max-width:680px;
                  margin:0 auto;
                  font-family:Arial, Helvetica, sans-serif;
                  color:#1f2937;
                ">
                  <h2 style="
                    margin:0 0 14px;
                    color:#12355b;
                  ">
                    Shared Tracker Activity
                  </h2>

                  <p>
                    Other tracker members recorded
                    <strong>${purchases.length}</strong>
                    ${
                      purchases.length === 1
                        ? "purchase"
                        : "purchases"
                    }
                    today.
                  </p>

                  <p>
                    <strong>Total new expenses:</strong>
                    ${formatEmailMoney(
                      transactionTotal
                    )}
                  </p>

                  <table style="
                    width:100%;
                    border-collapse:collapse;
                    margin-top:18px;
                  ">
                    <thead>
                      <tr>
                        <th style="
                          text-align:left;
                          padding:8px;
                          border-bottom:2px solid #12355b;
                        ">
                          Transaction
                        </th>
<th style="
  width:88px;
  text-align:right;
  padding:8px;
  border-bottom:2px solid #12355b;
  white-space:nowrap;
">
  Amount
</th>

                        <th style="
                          text-align:right;
                          padding:8px;
                          border-bottom:2px solid #12355b;
                        ">
                          Funding
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      ${purchaseRowsHtml}
                    </tbody>
                  </table>

                  <p style="
                    margin-top:20px;
                    color:#64748b;
                    font-size:13px;
                  ">
                    This summary reflects purchases currently recorded
                    in a shared Deadbeat Tracker. Funding status may
                    change if a member records or updates a transfer.
                  </p>
                </div>
              `,

              text: [
                "Deadbeat Tracker — Shared Activity Summary",
                "",
                `Other tracker members recorded ${purchases.length} ${
                  purchases.length === 1
                    ? "purchase"
                    : "purchases"
                } today.`,
                `Total new expenses: ${formatEmailMoney(
                  transactionTotal
                )}`,
                "",
                dailyDigestPurchaseLines(
                  purchases
                ),
                "",
                "Funding status may change if a member records or updates a transfer."
              ].join("\n")
            });

          if (error) {
            throw new Error(
              error.message ||
              "Resend could not send the daily digest."
            );
          }

          await pool.query(
            `
            update public
              .tracker_activity_digest_deliveries
            set
              delivery_status = 'sent',
              provider_message_id = $4,
              sent_at = now(),
              last_error = null,
              updated_at = now()

            where tracker_id = $1
              and recipient_user_id = $2
              and digest_local_date = $3
            `,
            [
              recipient.tracker_id,
              recipient.user_id,
              digestLocalDate,
              data?.id || null
            ]
          );

          summary.digests_sent += 1;

          summary.details.push({
            tracker_id: recipient.tracker_id,
            user_id: recipient.user_id,
            status: "sent",
            transaction_count:
              purchases.length
          });

        } catch (emailError) {
          const errorMessage = String(
            emailError?.message ||
            emailError
          ).slice(0, 2000);

          await pool.query(
            `
            update public
              .tracker_activity_digest_deliveries
            set
              delivery_status = 'failed',
              last_error = $4,
              updated_at = now()

            where tracker_id = $1
              and recipient_user_id = $2
              and digest_local_date = $3
            `,
            [
              recipient.tracker_id,
              recipient.user_id,
              digestLocalDate,
              errorMessage
            ]
          );

          summary.digests_failed += 1;

          summary.details.push({
            tracker_id: recipient.tracker_id,
            user_id: recipient.user_id,
            status: "failed",
            error: errorMessage
          });

          console.error(
            "Daily tracker activity digest failed:",
            {
              tracker_id: recipient.tracker_id,
              recipient_user_id:
                recipient.user_id,
              error: errorMessage
            }
          );
        }
      }

      return res.json({
        success: true,
        summary
      });

    } catch (error) {
      console.error(
        "run-daily-tracker-activity-digests error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to process daily tracker activity digests."
      });
    }
  }
);
// ============================================================
// BACKEND BUILD 1.1 — PLAID TRANSACTION SYNC AND RECURRING
// TRANSFER BANK MATCHING
// ============================================================

function utcDateKey(date) {
  return date.toISOString().slice(0, 10);
}

function currentUtcCompletionMonth() {
  return `${utcDateKey(new Date()).slice(0, 7)}-01`;
}

function scheduledDateForCurrentMonth(chargeDay) {
  const now = new Date();

  const year = now.getUTCFullYear();
  const monthIndex = now.getUTCMonth();

  const lastDayOfMonth = new Date(
    Date.UTC(year, monthIndex + 1, 0)
  ).getUTCDate();

  const safeDay = Math.min(
    Math.max(Number(chargeDay || 1), 1),
    lastDayOfMonth
  );

  return new Date(
    Date.UTC(year, monthIndex, safeDay)
  );
}

function addUtcDays(date, days) {
  const nextDate = new Date(date.getTime());

  nextDate.setUTCDate(
    nextDate.getUTCDate() + days
  );

  return nextDate;
}

async function storePlaidTransaction(
  trackerId,
  plaidItemId,
  transaction
) {
  await pool.query(
    `
    insert into public.plaid_transactions (
      tracker_id,
      plaid_item_id,
      plaid_account_id,
      plaid_transaction_id,
      pending_transaction_id,
      transaction_date,
      authorized_date,
      name,
      merchant_name,
      amount,
      iso_currency_code,
      pending,
      raw_transaction,
      updated_at
    )
    values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9,
      $10, $11, $12, $13::jsonb, now()
    )
    on conflict (plaid_transaction_id)
    do update set
      tracker_id = excluded.tracker_id,
      plaid_item_id = excluded.plaid_item_id,
      plaid_account_id = excluded.plaid_account_id,
      pending_transaction_id =
        excluded.pending_transaction_id,
      transaction_date = excluded.transaction_date,
      authorized_date = excluded.authorized_date,
      name = excluded.name,
      merchant_name = excluded.merchant_name,
      amount = excluded.amount,
      iso_currency_code = excluded.iso_currency_code,
      pending = excluded.pending,
      raw_transaction = excluded.raw_transaction,
      updated_at = now()
    `,
    [
      trackerId,
      plaidItemId,
      transaction.account_id,
      transaction.transaction_id,
      transaction.pending_transaction_id || null,
      transaction.date || null,
      transaction.authorized_date || null,
      transaction.name || null,
      transaction.merchant_name || null,
      Number(transaction.amount || 0),
      transaction.iso_currency_code || null,
      transaction.pending === true,
      JSON.stringify(transaction),
    ]
  );
}

async function removePlaidTransaction(
  plaidTransactionId
) {
  if (!plaidTransactionId) return;

  await pool.query(
    `
    delete from public.plaid_transactions
    where plaid_transaction_id = $1
    `,
    [plaidTransactionId]
  );
}

async function syncPlaidItemTransactions(item) {
let cursor = item.transactions_cursor || null;
let hasMore = true;

const accessToken =
  decryptPlaidAccessToken(
    item.access_token
  );

  let pagesProcessed = 0;
  let addedCount = 0;
  let modifiedCount = 0;
  let removedCount = 0;

  while (hasMore) {
    const request = {
      access_token: accessToken,
    };

    if (cursor) {
      request.cursor = cursor;
    }

    const response =
      await plaidClient.transactionsSync(request);

    const data = response.data;

    const added = data.added || [];
    const modified = data.modified || [];
    const removed = data.removed || [];

    for (const transaction of added) {
      await storePlaidTransaction(
        item.tracker_id,
        item.plaid_item_id,
        transaction
      );

      addedCount += 1;
    }

    for (const transaction of modified) {
      await storePlaidTransaction(
        item.tracker_id,
        item.plaid_item_id,
        transaction
      );

      modifiedCount += 1;
    }

    for (const removedTransaction of removed) {
      await removePlaidTransaction(
        removedTransaction.transaction_id
      );

      removedCount += 1;
    }

    cursor = data.next_cursor;
    hasMore = data.has_more === true;
    pagesProcessed += 1;
  }

  await pool.query(
    `
    update public.plaid_items
    set
      transactions_cursor = $2,
      transactions_sync_initialized_at =
        coalesce(
          transactions_sync_initialized_at,
          now()
        ),
      transactions_last_synced_at = now(),
      transactions_sync_error = null
    where plaid_item_id = $1
    `,
    [
      item.plaid_item_id,
      cursor,
    ]
  );

  return {
    pages_processed: pagesProcessed,
    added: addedCount,
    modified: modifiedCount,
    removed: removedCount,
  };
}

async function recordPlaidSyncFailure(
  plaidItemId,
  error
) {
  await pool.query(
    `
    update public.plaid_items
    set transactions_sync_error = $2
    where plaid_item_id = $1
    `,
    [
      plaidItemId,
      error?.message || String(error),
    ]
  );
}
/*
  STEP 8 — USER-REQUESTED PLAID TRANSACTION SYNC

  This refreshes stored Plaid transaction data only for
  the signed-in user's owned linked institutions.

  It does not create tracker entries, alter tracker-ledger
  balances, confirm recurring transfers, or move money.
*/
app.post(
  "/refresh-plaid-transactions",
  requireVerifiedTrackerMember,
  async (req, res) => {
    const trackerId = req.authenticatedTrackerId;

    const authenticatedUserId =
      req.authenticatedUserId;

    const summary = {
      items_processed: 0,
      items_failed: 0,
      item_results: []
    };

    try {
      /*
        Only retrieve Plaid Items belonging to both:
        - the current tracker; and
        - the signed-in tracker member.
      */
      const { rows: plaidItems } =
        await pool.query(
          `
          select
            tracker_id,
            plaid_item_id,
            access_token,
            transactions_cursor
          from public.plaid_items
          where tracker_id = $1
            and owner_user_id = $2
          order by created_at asc
          `,
          [
            trackerId,
            authenticatedUserId
          ]
        );

      if (!plaidItems.length) {
        return res.json({
          success: true,
          summary,
          message:
            "No Plaid-linked institutions owned by the signed-in user were available to refresh."
        });
      }

      for (const item of plaidItems) {
        try {
          const itemResult =
            await syncPlaidItemTransactions(
              item
            );

          summary.items_processed += 1;

          summary.item_results.push({
            plaid_item_id: item.plaid_item_id,
            status: "synced",
            ...itemResult
          });

        } catch (error) {
          summary.items_failed += 1;

          await recordPlaidSyncFailure(
            item.plaid_item_id,
            error
          );

          summary.item_results.push({
            plaid_item_id: item.plaid_item_id,
            status: "failed",
            error:
              error?.message || String(error)
          });

          console.error(
            "User-requested Plaid transaction sync failed:",
            {
              tracker_id: trackerId,
              plaid_item_id: item.plaid_item_id,
              error:
                error?.message || String(error)
            }
          );
        }
      }

      console.log(
        "USER-REQUESTED-PLAID-TRANSACTION-SYNC completed:",
        {
          tracker_id: trackerId,
          items_processed:
            summary.items_processed,
          items_failed:
            summary.items_failed
        }
      );

      return res.json({
        success: true,
        summary,
        message:
          summary.items_failed
            ? "Some linked institutions refreshed successfully. See the returned item status for any failures."
            : "Linked bank transactions refreshed successfully."
      });

    } catch (error) {
      console.error(
        "refresh-plaid-transactions error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to refresh linked bank transactions."
      });
    }
  }
);
function utcCalendarDate(year, monthIndex, requestedDay) {
  const lastDayOfMonth = new Date(
    Date.UTC(year, monthIndex + 1, 0)
  ).getUTCDate();

  const safeDay = Math.min(
    Math.max(Number(requestedDay) || 1, 1),
    lastDayOfMonth
  );

  return new Date(
    Date.UTC(year, monthIndex, safeDay)
  );
}

function currentStatementCycleForCard(
  asOfDate,
  cycleEndDay
) {
  const normalizedCycleEndDay = Number(cycleEndDay);

  if (
    !Number.isInteger(normalizedCycleEndDay) ||
    normalizedCycleEndDay < 1 ||
    normalizedCycleEndDay > 31
  ) {
    return null;
  }

  const asOf = new Date(
    Date.UTC(
      asOfDate.getUTCFullYear(),
      asOfDate.getUTCMonth(),
      asOfDate.getUTCDate()
    )
  );

  const thisMonthCycleEnd = utcCalendarDate(
    asOf.getUTCFullYear(),
    asOf.getUTCMonth(),
    normalizedCycleEndDay
  );

  const statementCycleEnd =
    asOf <= thisMonthCycleEnd
      ? thisMonthCycleEnd
      : utcCalendarDate(
          asOf.getUTCFullYear(),
          asOf.getUTCMonth() + 1,
          normalizedCycleEndDay
        );

  const previousCycleEnd = utcCalendarDate(
    statementCycleEnd.getUTCFullYear(),
    statementCycleEnd.getUTCMonth() - 1,
    normalizedCycleEndDay
  );

  const statementCycleStart = addUtcDays(
    previousCycleEnd,
    1
  );

  return {
    statementCycleStart,
    statementCycleEnd,
    statementCycleStartKey: utcDateKey(
      statementCycleStart
    ),
    statementCycleEndKey: utcDateKey(
      statementCycleEnd
    ),
  };
}

function scheduledDateWithinStatementCycle(
  statementCycleStart,
  statementCycleEnd,
  chargeDay
) {
  const normalizedChargeDay = Number(chargeDay);

  if (
    !Number.isInteger(normalizedChargeDay) ||
    normalizedChargeDay < 1 ||
    normalizedChargeDay > 31
  ) {
    return null;
  }

  let cursor = new Date(
    Date.UTC(
      statementCycleStart.getUTCFullYear(),
      statementCycleStart.getUTCMonth(),
      1
    )
  );

  const finalMonth = new Date(
    Date.UTC(
      statementCycleEnd.getUTCFullYear(),
      statementCycleEnd.getUTCMonth(),
      1
    )
  );

  while (cursor <= finalMonth) {
    const candidate = utcCalendarDate(
      cursor.getUTCFullYear(),
      cursor.getUTCMonth(),
      normalizedChargeDay
    );

    if (
      candidate >= statementCycleStart &&
      candidate <= statementCycleEnd
    ) {
      return candidate;
    }

    cursor = new Date(
      Date.UTC(
        cursor.getUTCFullYear(),
        cursor.getUTCMonth() + 1,
        1
      )
    );
  }

  return null;
}

function utcMonthStartKey(dateValue) {
  const dateKey = utcDateKey(dateValue);

  return `${dateKey.slice(0, 7)}-01`;
}
async function matchRecurringTransfersFromBank() {
  const today = new Date();
  const todayKey = utcDateKey(today);

  /*
    Eligible items are recurring transfers that:
    - remain active;
    - explicitly permit bank matching;
    - move cash;
    - are tied to a local Plaid-backed bank account; and
    - belong to a card with a configured statement-cycle end day.

    Completion status is evaluated per card statement cycle below,
    because statement-cycle dates differ by card.
  */
  const { rows: recurringTransfers } =
    await pool.query(
      `
      select
        recurring.id as recurring_charge_id,
        recurring.tracker_id,
        recurring.card_id,
        recurring.amount as recurring_amount,
        recurring.charge_day,
        recurring.bank_match_description,

        card.cycle_end_day,

        linked.plaid_account_id

      from public.card_recurring_charges as recurring

      join public.cards as card
        on card.id = recurring.card_id
       and card.tracker_id = recurring.tracker_id

      join public.bank_accounts as bank
        on bank.id = recurring.bank_account_id
       and bank.tracker_id = recurring.tracker_id

      join public.linked_accounts as linked
        on linked.id::text =
             bank.plaid_linked_account_id

      where recurring.active is distinct from false
        and recurring.cash_moved = true
        and recurring.bank_match_enabled = true
        and recurring.bank_account_id is not null
        and bank.active is distinct from false
      `
    );

  const summary = {
    eligible: recurringTransfers.length,
    matched: 0,
    already_completed: 0,
    skipped_invalid_configuration: 0,
    skipped_not_due: 0,
    skipped_outside_window: 0,
    skipped_ambiguous: 0,
    skipped_no_match: 0,
    errors: [],
  };

  for (const recurring of recurringTransfers) {
    try {
      const statementCycle =
        currentStatementCycleForCard(
          today,
          recurring.cycle_end_day
        );

      if (!statementCycle) {
        summary.skipped_invalid_configuration += 1;

        console.warn(
          "Recurring transfer skipped: invalid card cycle_end_day.",
          {
            recurring_charge_id:
              recurring.recurring_charge_id,
            card_id: recurring.card_id,
            cycle_end_day: recurring.cycle_end_day,
          }
        );

        continue;
      }

      const scheduledDate =
        scheduledDateWithinStatementCycle(
          statementCycle.statementCycleStart,
          statementCycle.statementCycleEnd,
          recurring.charge_day
        );

      if (!scheduledDate) {
        summary.skipped_invalid_configuration += 1;

        console.warn(
          "Recurring transfer skipped: invalid charge_day.",
          {
            recurring_charge_id:
              recurring.recurring_charge_id,
            charge_day: recurring.charge_day,
          }
        );

        continue;
      }

      /*
        Do not process an already confirmed recurring transfer
        for this specific statement cycle.
      */
      const { rows: existingCompletion } =
        await pool.query(
          `
          select id
          from public.recurring_transfer_completions
          where recurring_charge_id = $1
            and statement_cycle_start_date = $2
          limit 1
          `,
          [
            recurring.recurring_charge_id,
            statementCycle.statementCycleStartKey,
          ]
        );

      if (existingCompletion.length) {
        summary.already_completed += 1;
        continue;
      }

      const scheduledDateKey = utcDateKey(
        scheduledDate
      );

      /*
        Do not evaluate a transfer until the calendar day after
        its scheduled date. This retains the existing app behavior.
      */
      if (todayKey <= scheduledDateKey) {
        summary.skipped_not_due += 1;
        continue;
      }

      /*
        Limit automatic confirmation to the scheduled date plus
        five days, preventing stale or unrelated transactions
        from being auto-confirmed.
      */
      const latestMatchDate = addUtcDays(
        scheduledDate,
        5
      );

      const latestMatchDateKey = utcDateKey(
        latestMatchDate
      );

      if (todayKey > latestMatchDateKey) {
        summary.skipped_outside_window += 1;
        continue;
      }

      const description = String(
        recurring.bank_match_description || ""
      ).trim();

      const { rows: candidates } =
        await pool.query(
          `
          select
            plaid_transaction_id,
            transaction_date,
            name,
            merchant_name,
            amount
          from public.plaid_transactions
          where tracker_id = $1
            and plaid_account_id = $2
            and pending = false
            and transaction_date >= $3
            and transaction_date <= $4
            and amount > 0
            and abs(amount - $5) < 0.01
            and (
              $6 = ''
              or coalesce(name, '') ilike
                   '%' || $6 || '%'
              or coalesce(merchant_name, '') ilike
                   '%' || $6 || '%'
            )
          order by transaction_date asc
          limit 2
          `,
          [
            recurring.tracker_id,
            recurring.plaid_account_id,
            scheduledDateKey,
            latestMatchDateKey,
            Number(recurring.recurring_amount || 0),
            description,
          ]
        );

      if (!candidates.length) {
        summary.skipped_no_match += 1;
        continue;
      }

      /*
        Two possible matches is not high confidence. Leave the
        item available for manual confirmation rather than choosing.
      */
      if (candidates.length !== 1) {
        summary.skipped_ambiguous += 1;
        continue;
      }

      const candidate = candidates[0];

      const insertResult = await pool.query(
        `
        insert into public.recurring_transfer_completions (
          tracker_id,
          card_id,
          recurring_charge_id,
          completion_month,
          statement_cycle_start_date,
          statement_cycle_end_date,
          completed_on,
          confirmation_source,
          bank_transaction_id
        )
        values (
          $1, $2, $3, $4, $5, $6, $7, 'bank', $8
        )
        on conflict (
          recurring_charge_id,
          statement_cycle_start_date
        )
        do nothing
        `,
        [
          recurring.tracker_id,
          recurring.card_id,
          recurring.recurring_charge_id,

          /*
            Retained only for compatibility with the legacy column.
            Statement-cycle columns are now authoritative.
          */
          utcMonthStartKey(candidate.transaction_date),

          statementCycle.statementCycleStartKey,
          statementCycle.statementCycleEndKey,
          candidate.transaction_date,
          candidate.plaid_transaction_id,
        ]
      );

      if (insertResult.rowCount === 1) {
        summary.matched += 1;

        console.log(
          "Recurring transfer bank-confirmed:",
          {
            recurring_charge_id:
              recurring.recurring_charge_id,
            statement_cycle_start_date:
              statementCycle.statementCycleStartKey,
            statement_cycle_end_date:
              statementCycle.statementCycleEndKey,
            plaid_transaction_id:
              candidate.plaid_transaction_id,
          }
        );
      }
    } catch (error) {
      console.error(
        "Recurring transfer match error:",
        error
      );

      summary.errors.push(
        error?.message || String(error)
      );
    }
  }

  return summary;
}
// ============================================================
// BACKEND BUILD 1.2 — AUTOMATIC LATE-FEE EVALUATION
// ============================================================

function currentUtcDateParts() {
  const now = new Date();

  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  };
}

async function evaluateAutomaticLateFees() {
  const today = currentUtcDateParts();

  const automaticFeesEnabled =
    process.env.AUTO_LATE_FEES_ENABLED === "true";

  const summary = {
    enabled: automaticFeesEnabled,
    cards_reviewed: 0,
    eligible: 0,
    created: 0,
    skipped_not_overdue: 0,
    skipped_no_balance: 0,
    skipped_minimum_covered: 0,
    skipped_fee_canceled: 0,
    skipped_fee_exists: 0,
    errors: [],
    candidates: [],
  };

  const { rows: cards } = await pool.query(
    `
    select
      card.id,
      card.tracker_id,
      card.name,
      card.minimum_payment,
      card.due_day,
      card.late_fee_amount,
      card.starting_balance,

      tracker.owner_id as created_by,

      greatest(
        0,
        coalesce(card.starting_balance, 0) +
        coalesce(
          sum(
            case
              when entry.entry_type = 'expense'
                and not (
                  coalesce(
                    entry.is_auto_late_fee,
                    false
                  )
                  and coalesce(
                    entry.late_fee_canceled,
                    false
                  )
                )
              then coalesce(entry.amount, 0)

              when entry.entry_type = 'payment'
              then -coalesce(entry.amount, 0)

              else 0
            end
          ),
          0
        )
      ) as current_balance

    from public.cards as card

    join public.trackers as tracker
      on tracker.id = card.tracker_id

    left join public.entries as entry
      on entry.card_id = card.id

    where coalesce(card.minimum_payment, 0) > 0
      and card.due_day is not null
      and coalesce(card.late_fee_amount, 0) > 0

    group by
      card.id,
      tracker.owner_id
    `
  );

  for (const card of cards) {
    try {
      summary.cards_reviewed += 1;

      const currentBalance =
        Number(card.current_balance || 0);

      if (currentBalance <= 0) {
        summary.skipped_no_balance += 1;
        continue;
      }

      const cycle = getPaymentCycleDates(
        today,
        card.due_day
      );

      const dueDateKey = formatDateKey(
        cycle.dueDate
      );

      /*
        A late fee becomes eligible only on the calendar day
        after the card's actual due date.
      */
      if (
        compareCalendarDates(
          today,
          cycle.dueDate
        ) <= 0
      ) {
        summary.skipped_not_overdue += 1;
        continue;
      }

const paymentWindowStartKey = formatDateKey(
  shiftCalendarDate(
    cycle.previousDueDate,
    1
  )
);
      const { rows: paymentRows } =
        await pool.query(
          `
select amount
from public.entries
where tracker_id = $1
  and card_id = $2
  and entry_type = 'payment'
  and coalesce(cash_moved, false) = true
  and coalesce(is_planned_payment, false) = false
  and entry_date >= $3
  and entry_date <= $4
          `,
[
  card.tracker_id,
  card.id,
  paymentWindowStartKey,
  dueDateKey,
]
        );

      const paymentsRecorded = paymentRows.reduce(
        (sum, payment) =>
          sum + Number(payment.amount || 0),
        0
      );

      const minimumPayment =
        Number(card.minimum_payment || 0);

      const shortfall = Math.max(
        0,
        minimumPayment - paymentsRecorded
      );
      /*
        If a qualifying minimum payment was recorded for this
        exact due-date cycle, any previously generated tracker
        estimate is no longer applicable.

        Retain the record for audit/history, but silently exclude
        it from balances, funding requirements, and routine views.
      */
      if (shortfall <= 0) {
        const cancellationResult =
          await pool.query(
            `
            update public.entries
            set late_fee_canceled = true

            where tracker_id = $1
              and card_id = $2
              and is_auto_late_fee = true
              and late_fee_due_date = $3
              and coalesce(late_fee_canceled, false) = false
            `,
            [
              card.tracker_id,
              card.id,
              dueDateKey
            ]
          );

        summary.skipped_minimum_covered += 1;

        if (cancellationResult.rowCount > 0) {
          summary.details = summary.details || [];

          summary.details.push({
            card: card.name,
            status: "late_fee_silently_canceled",
            due_date: dueDateKey
          });
        }

        continue;
      }
      /*
        A canceled late fee remains the permanent override for
        this specific card and due-date cycle.
      */
      const { rows: canceledFeeRows } =
        await pool.query(
          `
          select id
          from public.entries
          where card_id = $1
            and is_auto_late_fee = true
            and late_fee_due_date = $2
            and late_fee_canceled = true
          limit 1
          `,
          [
            card.id,
            dueDateKey,
          ]
        );

      if (canceledFeeRows.length) {
        summary.skipped_fee_canceled += 1;
        continue;
      }

      const { rows: existingFeeRows } =
        await pool.query(
          `
          select id
          from public.entries
          where card_id = $1
            and is_auto_late_fee = true
            and late_fee_due_date = $2
          limit 1
          `,
          [
            card.id,
            dueDateKey,
          ]
        );

      if (existingFeeRows.length) {
        summary.skipped_fee_exists += 1;
        continue;
      }

      summary.eligible += 1;

      const feeDateKey = formatDateKey(
        shiftCalendarDate(
          cycle.dueDate,
          1
        )
      );

      const candidate = {
        card_name: card.name,
        fee_amount:
          Number(card.late_fee_amount || 0),
        payment_shortfall: shortfall,
        actual_due_date: dueDateKey,
        fee_date: feeDateKey,
      };

      summary.candidates.push(candidate);

      /*
        Dry-run mode is the default. No fee is created unless
        AUTO_LATE_FEES_ENABLED is explicitly set to true.
      */
      if (!automaticFeesEnabled) {
        continue;
      }

      const { rowCount } = await pool.query(
        `
        insert into public.entries (
          tracker_id,
          card_id,
          created_by,
          entry_type,
          merchant,
          amount,
          entry_date,
          category,
          notes,
          cash_moved,
          is_auto_late_fee,
          late_fee_due_date,
          late_fee_canceled
        )
        values (
          $1, $2, $3,
          'expense',
          $4, $5, $6,
          'Fees',
          $7,
          false,
          true,
          $8,
          false
        )
        on conflict do nothing
        `,
        [
          card.tracker_id,
          card.id,
          card.created_by,
          `Late Fee — ${card.name}`,
          Number(card.late_fee_amount || 0),
          feeDateKey,
          `Automatically recorded after the minimum ` +
            `payment remained unpaid for the due date ` +
            `${dueDateKey}.`,
          dueDateKey,
        ]
      );

      if (rowCount === 1) {
        summary.created += 1;
      }

    } catch (error) {
      console.error(
        "Automatic late-fee evaluation error:",
        error
      );

      summary.errors.push(
        error?.message || String(error)
      );
    }
  }

  return summary;
}
// ============================================================
// BACKEND SECURITY BUILD 1.5 — PLAID TOKEN ENCRYPTION MIGRATION
// ============================================================

app.post(
  "/migrate-plaid-access-token-encryption",
  async (req, res) => {
    const migrationSecret =
      req.headers[
        "x-plaid-token-migration-secret"
      ];

    if (
      !migrationSecret ||
      migrationSecret !==
        process.env.PLAID_TOKEN_MIGRATION_SECRET
    ) {
      return res.status(401).json({
        error:
          "Unauthorized Plaid token migration request.",
      });
    }

    const summary = {
      reviewed: 0,
      migrated: 0,
      already_encrypted: 0,
      failed: 0,
      errors: [],
    };

    try {
      const { rows: items } = await pool.query(
        `
        select
          plaid_item_id,
          access_token
        from public.plaid_items
        where access_token is not null
        `
      );

      for (const item of items) {
        summary.reviewed += 1;

        try {
          const storedToken = String(
            item.access_token || ""
          );

          if (storedToken.startsWith(
            PLAID_TOKEN_ENCRYPTION_PREFIX
          )) {
            summary.already_encrypted += 1;
            continue;
          }

          const encryptedToken =
            encryptPlaidAccessToken(
              storedToken
            );

          await pool.query(
            `
            update public.plaid_items
            set access_token = $2
            where plaid_item_id = $1
            `,
            [
              item.plaid_item_id,
              encryptedToken,
            ]
          );

          summary.migrated += 1;

        } catch (error) {
          summary.failed += 1;

          summary.errors.push(
            error?.message || String(error)
          );

          console.error(
            "Plaid token migration error:",
            {
              plaid_item_id:
                item.plaid_item_id,
              error:
                error?.message || String(error),
            }
          );
        }
      }

      return res.json({
        success: true,
        summary,
      });

    } catch (error) {
      console.error(
        "Plaid token migration route error:",
        error
      );

      return res.status(500).json({
        error:
          "Plaid token migration failed.",
        details:
          error?.message || String(error),
      });
    }
  }
);
/*
  Protected daily job.

  It intentionally accepts no tracker ID from a browser or user.
  The job syncs server-stored Plaid Items, then performs only
  high-confidence recurring-transfer matches.
*/
app.post(
  "/run-recurring-transfer-bank-match",
  async (req, res) => {
    const jobSecret =
      req.headers[
        "x-recurring-transfer-job-secret"
      ];

    if (
      !jobSecret ||
      jobSecret !==
        process.env.RECURRING_TRANSFER_JOB_SECRET
    ) {
      return res.status(401).json({
        error:
          "Unauthorized recurring-transfer job request",
      });
    }

    const summary = {
      items_processed: 0,
      items_failed: 0,
      item_results: [],
      matches: null,
    late_fees: null,
      };

    try {
      const { rows: plaidItems } =
        await pool.query(
          `
          select
            tracker_id,
            plaid_item_id,
            access_token,
            transactions_cursor
          from public.plaid_items
          order by created_at asc
          `
        );

      for (const item of plaidItems) {
        try {
          const itemResult =
            await syncPlaidItemTransactions(item);

          summary.items_processed += 1;

          summary.item_results.push({
            plaid_item_id: item.plaid_item_id,
            status: "synced",
            ...itemResult,
          });

        } catch (error) {
          summary.items_failed += 1;

          await recordPlaidSyncFailure(
            item.plaid_item_id,
            error
          );

          summary.item_results.push({
            plaid_item_id: item.plaid_item_id,
            status: "failed",
            error:
              error?.message || String(error),
          });

          console.error(
            "Plaid transaction sync failed:",
            item.plaid_item_id,
            error
          );
        }
      }

      summary.matches =
        await matchRecurringTransfersFromBank();
summary.late_fees =
  await evaluateAutomaticLateFees();
      return res.json({
        success: true,
        summary,
      });

    } catch (error) {
      console.error(
        "run-recurring-transfer-bank-match error:",
        error
      );

      return res.status(500).json({
        error:
          "Failed to run recurring-transfer bank match",
        details:
          error?.message || String(error),
      });
    }
  }
);
// ============================================================
// REFERRAL LINKS — PERSONAL LINK GENERATION AND ATTRIBUTION
// ============================================================

function normalizedAppBaseUrl() {
  return String(
    process.env.APP_BASE_URL || ""
  )
    .trim()
    .replace(/\/+$/, "");
}

function createReferralCode() {
  /*
    URL-safe, random, non-sequential code.
    The database unique constraint remains authoritative for
    collision protection.
  */
  return `DBT-${crypto
    .randomBytes(12)
    .toString("base64url")
    .toUpperCase()}`;
}

async function findOrCreateReferralLink(userId) {
  const existingResult = await pool.query(
    `
    select
      id,
      referral_code
    from public.referral_links
    where owner_user_id = $1
    limit 1
    `,
    [userId]
  );

  if (existingResult.rows.length) {
    return existingResult.rows[0];
  }

  /*
    Retry only for the extremely unlikely event that a random
    referral-code collision occurs, or if another request creates
    this user's link at the same time.
  */
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const referralCode = createReferralCode();

    try {
      const insertResult = await pool.query(
        `
        insert into public.referral_links (
          owner_user_id,
          referral_code
        )
        values ($1, $2)

        on conflict (owner_user_id)
        do nothing

        returning
          id,
          referral_code
        `,
        [
          userId,
          referralCode
        ]
      );

      if (insertResult.rows.length) {
        return insertResult.rows[0];
      }

      /*
        Another request may have created this user's link first.
      */
      const concurrentResult = await pool.query(
        `
        select
          id,
          referral_code
        from public.referral_links
        where owner_user_id = $1
        limit 1
        `,
        [userId]
      );

      if (concurrentResult.rows.length) {
        return concurrentResult.rows[0];
      }

    } catch (error) {
      /*
        PostgreSQL 23505 means the generated referral code collided
        with an existing code. Generate a new random code and retry.
      */
      if (error?.code !== "23505") {
        throw error;
      }
    }
  }

  throw new Error(
    "Unable to create a unique referral link."
  );
}

/*
  Returns the signed-in user's permanent personal referral link.

  This link is for referral attribution only. It does not provide
  access to a tracker, cards, transactions, bank accounts, or any
  other shared data.
*/
app.get(
  "/my-referral-link",
  requireVerifiedUser,
  async (req, res) => {
    try {
      const appBaseUrl = normalizedAppBaseUrl();

      if (!/^https:\/\//i.test(appBaseUrl)) {
        return res.status(500).json({
          error:
            "The application referral URL is not configured."
        });
      }

      const referralLink =
        await findOrCreateReferralLink(
          req.authenticatedUserId
        );

      return res.json({
        success: true,
        referral_code:
          referralLink.referral_code,

        referral_url:
          `${appBaseUrl}/?ref=${encodeURIComponent(
            referralLink.referral_code
          )}`
      });

    } catch (error) {
      console.error(
        "my-referral-link error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to prepare your referral link."
      });
    }
  }
);

/*
  Records referral attribution for the signed-in user.

  Safeguards:
  - the browser supplies only a referral code;
  - the server derives both users from trusted records;
  - a person cannot refer themselves;
  - one referred account can have only one referrer;
  - no billing reward is awarded here.
*/
app.post(
  "/apply-referral",
  requireVerifiedUser,
  async (req, res) => {
    const referralCode = String(
      req.body?.referral_code || ""
    )
      .trim()
      .toUpperCase();

    if (
      !/^DBT-[A-Z0-9_-]{8,100}$/.test(
        referralCode
      )
    ) {
      return res.status(400).json({
        error:
          "This referral link is invalid."
      });
    }

    const client = await pool.connect();
    let transactionStarted = false;

    try {
      await client.query("BEGIN");
      transactionStarted = true;

      const referralLinkResult =
        await client.query(
          `
          select
            id,
            owner_user_id,
            referral_code
          from public.referral_links
          where referral_code = $1
          limit 1
          for share
          `,
          [referralCode]
        );

      const referralLink =
        referralLinkResult.rows[0];

      if (!referralLink) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(404).json({
          error:
            "This referral link is not valid."
        });
      }

      if (
        referralLink.owner_user_id ===
        req.authenticatedUserId
      ) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(400).json({
          error:
            "You cannot apply your own referral link."
        });
      }

      /*
        Referral attribution must occur before the referred person
        begins a subscription. This prevents retroactive application
        of a referral after billing has started.
      */
      const billingResult = await client.query(
        `
        select id
        from public.billing_subscriptions
        where user_id = $1
        limit 1
        `,
        [req.authenticatedUserId]
      );

      if (billingResult.rows.length) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(409).json({
          error:
            "A referral link must be applied before subscription setup begins."
        });
      }

      const existingReferralResult =
        await client.query(
          `
          select
            referrer_user_id
          from public.referrals
          where referred_user_id = $1
          limit 1
          for update
          `,
          [req.authenticatedUserId]
        );

      const existingReferral =
        existingReferralResult.rows[0];

      if (existingReferral) {
        await client.query("COMMIT");
        transactionStarted = false;

        if (
          existingReferral.referrer_user_id ===
          referralLink.owner_user_id
        ) {
return res.json({
  success: true,
  applied: false,
  already_applied: true,
  message:
    "This referral link is already applied to your account."
});
        }

        return res.status(409).json({
          error:
            "A different referral link has already been applied to this account."
        });
      }

      /*
        Associate the attribution with the referred person's owned
        tracker when one exists. Referral qualification remains tied
        to the account, not tracker sharing.
      */
      const trackerResult = await client.query(
        `
        select id
        from public.trackers
        where owner_id = $1
        order by created_at asc
        limit 1
        `,
        [req.authenticatedUserId]
      );

      const referredTrackerId =
        trackerResult.rows[0]?.id || null;

      await client.query(
        `
        insert into public.referrals (
          referral_link_id,
          referrer_user_id,
          referred_user_id,
          referred_tracker_id
        )
        values ($1, $2, $3, $4)
        `,
        [
          referralLink.id,
          referralLink.owner_user_id,
          req.authenticatedUserId,
          referredTrackerId
        ]
      );

      await client.query("COMMIT");
      transactionStarted = false;

      console.log(
        "Referral attribution recorded:",
        {
          referral_code: referralLink.referral_code,
          referrer_user_id:
            referralLink.owner_user_id,
          referred_user_id:
            req.authenticatedUserId
        }
      );

return res.json({
  success: true,
  applied: true,
  message:
    "Referral link applied successfully."
});

    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error(
            "Referral attribution rollback error:",
            rollbackError
          );
        }
      }

      console.error(
        "apply-referral error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to apply the referral link."
      });

    } finally {
      client.release();
    }
  }
);
/*
  Sends a referral email through the same Resend configuration used
  for secure tracker invitations.

  A referral email:
  - uses the sender's permanent personal referral URL;
  - does not share a tracker;
  - does not grant access to cards, accounts, transactions, or
    financial information;
  - does not create a referral record by itself.
*/
app.post(
  "/send-referral-email",
  requireVerifiedUser,
  async (req, res) => {
    try {
      if (
!resend ||
!process.env.RESEND_FROM_EMAIL?.trim()
      ) {
        return res.status(503).json({
          error:
            "Referral email is not configured on the backend."
        });
      }

      const recipientEmail = String(
        req.body?.recipient_email || ""
      )
        .trim()
        .toLowerCase();

      if (!validEmailAddress(recipientEmail)) {
        return res.status(400).json({
          error:
            "Enter a valid friend's email address."
        });
      }

      if (
        recipientEmail ===
        String(req.authenticatedUserEmail || "")
          .trim()
          .toLowerCase()
      ) {
        return res.status(400).json({
          error:
            "You cannot send a referral email to your own address."
        });
      }

      const appBaseUrl = normalizedAppBaseUrl();

      if (!/^https:\/\//i.test(appBaseUrl)) {
        return res.status(500).json({
          error:
            "The application referral URL is not configured."
        });
      }

      /*
        Retrieves the user's existing stable referral code or creates
        it only if one does not already exist.
      */
      const referralLink =
        await findOrCreateReferralLink(
          req.authenticatedUserId
        );

      const referralUrl =
        `${appBaseUrl}/?ref=${encodeURIComponent(
          referralLink.referral_code
        )}`;

      const safeReferralUrl =
        escapeEmailHtml(referralUrl);

      const safeReferralCode =
        escapeEmailHtml(
          referralLink.referral_code
        );

      const { data, error } =
        await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL,
          to: [recipientEmail],

          subject:
            "Try Deadbeat Tracker",

          html: `
            <h2>You've been referred to Deadbeat Tracker</h2>

            <p>
              A friend invited you to create your own independent
              Deadbeat Tracker.
            </p>

            <p>
              Your tracker will be private. This referral does
              <b>not</b> give you access to the sender's tracker,
              cards, bank accounts, transactions, or financial data.
            </p>

            <p>
              <a href="${safeReferralUrl}">
                Create Your Tracker
              </a>
            </p>

            <p>
              If the button does not open, use this referral link:
            </p>

            <p>
              <a href="${safeReferralUrl}">
                ${safeReferralUrl}
              </a>
            </p>

            <p>
              Referral code: <b>${safeReferralCode}</b>
            </p>
          `,

          text: [
            "You've been referred to Deadbeat Tracker.",
            "",
            "Create your own independent private tracker using this referral link:",
            referralUrl,
            "",
            `Referral code: ${referralLink.referral_code}`,
            "",
            "This referral does not provide access to the sender's tracker, cards, bank accounts, transactions, or financial information."
          ].join("\n")
        });

      if (error) {
        console.error(
          "Resend referral email error:",
          error
        );

        return res.status(502).json({
          error:
            "The email provider could not send the referral email."
        });
      }

      console.log(
        "Referral email sent:",
        {
          sent_by: req.authenticatedUserId,
          resend_id: data?.id || null
        }
      );

      return res.json({
        success: true,
        message:
          "Referral email sent.",
        referral_url: referralUrl,
        resend_id: data?.id || null
      });

    } catch (error) {
      console.error(
        "send-referral-email error:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to send the referral email."
      });
    }
  }
);
// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Deadbeat Plaid server listening on port', PORT);
});
