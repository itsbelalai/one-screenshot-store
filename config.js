'use strict';
// Store settings. Every value can also be set with an environment variable.
//
// OWNER_EMAIL / OWNER_PASSWORD are only used the first time the store starts
// (leave OWNER_PASSWORD empty and a random one is created and printed for you),
// to create the owner account. After that the password lives (hashed) in the
// database, and you can change it from the owner dashboard (Settings tab).
module.exports = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '127.0.0.1',
  dbFile: process.env.DB_FILE || require('node:path').join(__dirname, 'data', 'store.db'),
  ownerEmail: process.env.OWNER_EMAIL || 'owner@belatte.local',
  ownerPassword: process.env.OWNER_PASSWORD || '',  // empty: a random password is made on first start and printed
  // Orders ship free ("Free 2-day shipping" on the site). Change if needed.
  shippingCents: 0,
  // Options (grinds) at or below this stock level show up as "low stock" for the owner.
  lowStockAt: 5,
};
