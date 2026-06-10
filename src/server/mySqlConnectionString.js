var mySqlConnectionString = {
    connection: {
        dev: {
          host: process.env.DBHOSTNAME,
          user: process.env.DBUNAME,
          password: process.env.DBPASS,
          database: process.env.DBNAME
        },
        qu: {
            host: 'localhost',
            user: 'root',
            password: 'root',
            database: 'voice_interview'
        }
    }
}

module.exports.mySqlConnectionString = mySqlConnectionString;