# Your own online store, made with Claude

**🇪🇬 بالعربي:** [README.ar.md](README.ar.md)

This is the exact store from my video. I built it with Claude from **one screenshot and one prompt**, then told Claude to make it mine.

It's a real, working store, not a picture of one:

- a storefront that works on phone, tablet and laptop
- customer accounts, and a cart that follows you to any device
- checkout that creates real orders with an order number (payments are in **test mode**, so no money moves)
- stock that goes down by itself when someone orders
- an owner dashboard: orders, stock, prices, email sign-ups, customer messages

It runs on your computer with nothing to install except Node.js, and Claude can set that up for you.

---

## 1. Get it

On this page, click the green **Code** button, then **Download ZIP**, and unzip it.

## 2. Open it in Claude

You need the **Claude desktop app** on a **paid plan**.

Open the **Code** tab, choose the unzipped folder, and send:

```
Start this store for me and give me the owner login. If Node.js is missing, install it first.
```

Claude starts it at http://localhost:3000. The first time it starts, it makes a random owner password just for your copy and saves it in `data/OWNER-LOGIN.txt`. The owner dashboard is at http://localhost:3000/admin.

## 3. Make it yours

Put a few photos of your product in the **my-photos** folder. Then copy this message, fill in the brackets, and send it to Claude:

```
Make this store mine.
- Brand name: [YOUR BRAND]
- Product: [WHAT YOU SELL], [PRICE], with these options: [OPTION 1, OPTION 2, OPTION 3]
- Photos: use the ones in the my-photos folder
- Colors: [YOUR COLORS, or "pick colors that fit my brand"]
Rewrite all the text for my product. Keep every feature working: accounts, cart, checkout, orders, stock and the owner dashboard. Test it, reset the database, and start it for me.
```

That's the same thing I did in the video. You can keep asking for changes in plain words: "add a second product", "make the buttons rounder", "add a page about us".

## 4. Want to start from your own screenshot instead?

Found a store design you like? Take a screenshot, put it in an empty folder as `design.png`, open that folder in Claude, and send the prompt in **[PROMPT.md](PROMPT.md)**. It's the exact one I used.

## 5. Before you share it: 12 quick checks

1. Open it in a private window. Is anything already filled in (cart, forms, counters)?
2. Is the main button on the first screen on a phone, a tablet and a laptop?
3. Click every button and link. Nothing should silently do nothing.
4. Shrink the window from wide to narrow. No sideways scroll, no text cut off.
5. Open the phone menu, then widen the window. The menu should close by itself.
6. On a phone, is everything big enough to tap, footer links included?
7. Type junk into search and forms: empty, an emoji, a very long email.
8. Press Add to cart 10 times. Does the count still make sense?
9. Turn the phone sideways. Can you still reach the cart and checkout?
10. Use only the keyboard (Tab). Can you always see where you are?
11. Open the browser console. No red errors.
12. Reload. Does what you did stick (cart, login)?

If something's off, send Claude a screenshot of it and write "fix this".

## 6. Going live (optional)

Out of the box the store runs on your computer and payments are **test payments**. To take real orders from real customers you need two more steps, both with your own accounts:

- **Real payments:** ask Claude to "connect real payments with Stripe, test mode first". You'll need your own Stripe account.
- **Online:** ask Claude to "put this store online" on a host you choose.

I didn't show these two steps in the video. Check your shop's legal pages, taxes and shipping before you sell.

---

BELATTE is my demo brand. Made by [@itsbelal.ai](https://instagram.com/itsbelal.ai) with Claude. Free to use for your own store (MIT license).
