# Running this project on Replit

This project is a static multi-page website. The `Start application` workflow
serves the project root on port 5000 with Python's built-in HTTP server.

To run it from a shell:

```sh
python3 -m http.server 5000 --bind 0.0.0.0
```

Open `/` for the landing page. Other pages are available at `/poklad.html`,
`/napiste.html`, `/kosik.html`, and `/sledovanie.html`.

No dependency installation, backend service, or secret is currently needed.
The README notes that the cart and forms are examples and do not submit
orders. Product images can be downloaded with `bash stiahni-fotky.sh` (already
run for this Replit workspace). They are illustrative; replace them with real
product photos before using the site to sell products.
