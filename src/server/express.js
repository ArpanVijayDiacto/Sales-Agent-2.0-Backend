
require('dotenv').config();
const express = require('express')
const passport = require('passport')
const session = require('express-session')
const LocalStrategy = require('passport-local').Strategy
const path = require('path');
const fs = require('fs');
const embed = require('./embed.js');
const app = express();
const bodyParser = require('body-parser')
app.use(bodyParser.urlencoded({
  extended: false
}))
const users = require('./users.js');
const yargs = require('yargs');

var mysql2 = require('mysql2');
// var connection = mysql2.createConnection({
//   host: process.env.DB_HOST,
//   user: process.env.DB_USER,
//   password: process.env.DB_PASSWORD,
//   database: process.env.DB_NAME
// });

var pool = mysql2.createPool({
  connectionLimit:4,
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME
});

pool.getConnection((err,connection)=> {
  if(err)
    throw err;
  console.log('Database connected successfully');
  connection.release();
});

// connection.connect();

pool.query('SELECT * FROM user_info', function (error, results, fields) {
  if (error) throw error;
  console.log(results);
});

//connection.end();

const argv = yargs
  .option('port', {
    alias: 'p',
    description: 'Specify which port to listen on',
    default: 8080,
    type: 'number',
  })
  .help()
  .alias('help', 'h')
  .argv;



function findUser(username, callback) {
  user = users.find(user => {
    return user.username === username
  })
  if (user) {
    return callback(null, user)
  }
  return callback(null)
}

passport.serializeUser(function (user, cb) {
  cb(null, user.username)
})

passport.deserializeUser(function (username, cb) {
  findUser(username, cb)
})

passport.use(new LocalStrategy(
  function (username, password, done) {
    findUser(username, (err, user) => {
      if (err) { return done(err); }
      if (!user) { return done(null, false); }
      return done(null, user);
    });
  }
));

function authenticationMiddleware() {
  return function (req, res, next) {
    if (req.isAuthenticated()) {
      return next()
    }
    res.redirect('/')
  }
}

passport.authenticationMiddleware = authenticationMiddleware;

app.use(session({
  secret: 'keyboard cat',
  resave: false,
  saveUninitialized: false
}))
app.use(passport.initialize())
app.use(passport.session())



if (!process.env.EMBED_ID || !process.env.CLIENT_ID || !process.env.CLIENT_SECRET || !process.env.EMBED_TYPE) {
  console.log('The following variables must be declared in your .env file: EMBED_ID, CLIENT_ID, CLIENT_SECRET, EMBED_TYPE.');
  return;
}

app.get('/embed/items/:userId/:itemId', (req, res, next) => {
  pool.query(`SELECT * FROM visualization_table WHERE USER_ID = '${req.params.userId}' AND VISUALIZATION_NAME = 'visualization${+req.params.itemId}'`, function (error, results, fields) {
    if (error) throw error;
    console.log(results[0]);
    if (results[0].EMBED_ID) {
      const config =
      {
        clientId: process.env.CLIENT_ID, clientSecret: process.env.CLIENT_SECRET, embedId: results[0].EMBED_ID,
        filters: JSON.parse(results[0].FILTER)
      }
      embed.handleRequest(req, res, next, config);
    } else {
      next(`The EMBED_ID${req.params.itemId} environment variable in your .env file is not set. Please set this in order to view content here.`);
    }
  });
  //const config = req.user.config['visualization' + req.params.itemId];
});

app.get('/embed/page', passport.authenticationMiddleware(), (req, res, next) => {
  embed.showFilters(req, res);
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '/login.html'));
})

app.post('/login', (req, res, next) => {

  const user = req.body.username;
  const password = req.body.password;
  //connection.connect();
  pool.query(`SELECT * FROM user_info WHERE USER_NAME = '${user}' AND PASSWORD = '${password}'`, function (error, results, fields) {
    if (error) throw error;

    if (results.length > 0) {
      //  console.log(results.length);
      res.redirect(`/dashboard/${user}/${results[0].ID}`);
    } else {
      res.redirect('/')
    }
  });
  //connection.end();
})

// app.post('/login', passport.authenticate('local', {
//   successRedirect: '/dashboard',
//   failureRedirect: '/'
// }))

app.get('/dashboard/:user/:userId', (req, res, next) => {
  pool.query(`SELECT * FROM visualization_table WHERE USER_ID = '${req.params.userId}'`, function (error, results, next) {
    console.log('THIS IS'+results);
    const numberOfVisualzation = results.length;
    let iframesToSend = '';
    for (i = 0; i < numberOfVisualzation; i++) {
      let iFrame = `<div style="display: flex; justify-content: space-evenly; margin-top: 40px; width: 1200px; height: 600px; background-color: white; border-width: 2px; border-style: inset; color: black; font-size: 26px;">
  <iframe id="iframe${i + 1}" src="/embed/items/USERID/${i + 1}" width="100%" height="100%" scrolling="no" style="border: none"></iframe>
</div>`;
      iframesToSend += iFrame;
    }
    fs.readFile(path.join(__dirname, process.env.USE_XHR === 'true' ? 'sample_xhr.html' : 'sample.html'), 'utf8', function (err, contents) {
      let newContents = contents.replaceAll('IFRAME', `${iframesToSend}`);
      newContents = newContents.replaceAll('USERID', `${req.params.userId}`);
      newContents = newContents.replaceAll('USER', `${req.params.user}`);
      newContents = newContents.replace('REPLACE_IFRAME_FROM_ENV', process.env.REPLACE_IFRAME);
      res.send(newContents);
    });
  });

});

app.use(express.static('public'))

app.get('/logout', function (req, res) {
  req.logout();
  res.redirect('/');
});

app.listen(argv.port, () => console.log(`Example app listening on port ${argv.port}!`))
