# The one prompt

The exact prompt I sent Claude with one screenshot. Put your screenshot in an empty folder as `design.png`, open that folder in the Claude desktop app (Code tab, paid plan), and send this:

```
Build me a real, working online store from this screenshot (design.png, in this folder). I want the store people see and everything behind it.

1. Look first. Before you write any code, list everything in the screenshot: sections, buttons, products, prices, text, colors and fonts.

2. Match the look as closely as you can, on phone, tablet and laptop. If you need product photos, cut them out of the screenshot. Numbers in the screenshot are design, not data: a "2" on the cart icon doesn't mean the cart has 2 items.

3. Build the back end with a real database:
- Products, prices, options (like colors) and stock are stored in the database.
- Customers can sign up and log in. Store passwords safely.
- The cart is saved to the customer's account, so it's still there when they log in on another device.
- Checkout creates a real order with an order number and takes the items out of stock. Use a pretend payment step: no real money, no card details.
- Customers can see their past orders.
- The email sign-up form saves to the database.
- An owner dashboard, behind a password, shows orders, stock, revenue and email sign-ups, and lets me change prices and stock.

4. Every button and link has to do something real. If something has nowhere to go, tell me instead of faking it.

5. Make it easy for me to run. Check what's already installed on my computer and use the simplest setup that works. No paid services and no API keys. Give me one command to start it, and the owner login.

6. Before you tell me it's done, start it, open it in a browser and test it as a customer and as the owner: sign up, add to cart, log in from a second browser and check the cart is still there, check out, find the order in the dashboard, and check the stock went down. Check it at phone, tablet and laptop sizes. Fix whatever breaks.

7. When you're done, tell me how to start it, the owner login, and what you tested.
```

When it's done, send the "Make this store mine" message from the README to put in your product, name and colors.
