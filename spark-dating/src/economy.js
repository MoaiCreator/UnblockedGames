// Prices, energy rules and the in-app shop catalogue. Change the numbers here to tune the economy.

export const ENERGY_MAX = 20; // likes a free user can store up
export const ENERGY_REFILL_MS = 6 * 60 * 1000; // one energy back every 6 minutes (full in 2 hours)
export const WELCOME_COINS = 30; // enough to try one Super Like
export const SUPER_LIKE_COINS = 25;
export const BOOST_MS = 30 * 60 * 1000;
export const CURRENCY = 'gbp';
export const ADS_EVERY_N_PROFILES = 5;

/** Things bought with real money. Prices are in pence. */
export const PRODUCTS = {
  coins_100: { name: '100 coins', price: 99, coins: 100 },
  coins_550: { name: '550 coins', price: 499, coins: 550, tag: 'Popular' },
  coins_1200: { name: '1,200 coins', price: 999, coins: 1200, tag: 'Best value' },
  plus_month: { name: 'Spark Plus — 30 days', price: 799, plusDays: 30 },
};

/** Things bought with coins. */
export const SPENDS = {
  energy_refill: { name: 'Refill energy', coins: 40 },
  boost: { name: 'Boost for 30 minutes', coins: 100 },
};

export const isPlus = (user, now) => user.plus_until > now;

/**
 * Works out how much energy someone has right now.
 * `anchor` is the time the next refill is counted from.
 */
export function settleEnergy(user, now) {
  if (user.energy >= ENERGY_MAX) return { energy: ENERGY_MAX, anchor: now, nextAt: null };
  const since = Math.max(0, now - user.energy_updated_at);
  const gained = Math.floor(since / ENERGY_REFILL_MS);
  const energy = Math.min(ENERGY_MAX, user.energy + gained);
  if (energy >= ENERGY_MAX) return { energy: ENERGY_MAX, anchor: now, nextAt: null };
  const anchor = user.energy_updated_at + gained * ENERGY_REFILL_MS;
  return { energy, anchor, nextAt: anchor + ENERGY_REFILL_MS };
}

/** What the app shows in the wallet bar. */
export function wallet(user, now) {
  const plus = isPlus(user, now);
  const { energy, nextAt } = settleEnergy(user, now);
  return {
    coins: user.coins,
    energy,
    energy_max: ENERGY_MAX,
    energy_next_at: plus ? null : nextAt,
    energy_refill_ms: ENERGY_REFILL_MS,
    unlimited: plus,
    plus_until: plus ? user.plus_until : null,
    boost_until: user.boost_until > now ? user.boost_until : null,
    super_like_coins: SUPER_LIKE_COINS,
  };
}

export function formatPrice(pence) {
  return `£${(pence / 100).toFixed(2)}`;
}
