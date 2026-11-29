// Fișierul de pornire pentru Plesk: extensia Node.js pornește aplicația cu Passenger, care rulează un fișier, fără argumente.
// E un server Next minim, în mod producție, pe build-ul din .next (făcut înainte cu `npm run build`).
process.env.NODE_ENV = process.env.NODE_ENV || 'production'
// Căile relative (.next, public/) se citesc din folderul aplicației, oricum ar fi pornit procesul.
process.chdir(__dirname)

const http = require('http')
const next = require('next')

const port = process.env.PORT || 3000
const app = next({ dev: false, dir: __dirname })
const handle = app.getRequestHandler()

app
  .prepare()
  .then(() => {
    http.createServer((req, res) => handle(req, res)).listen(port, () => {
      console.log(`Site-ul ascultă pe ${port}`)
    })
  })
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
