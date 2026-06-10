// usersDao.js

// --- POLYFILLS FOR PDF-PARSE (Node < 20.16.0) ---
if (!process.getBuiltinModule) {
    process.getBuiltinModule = require;
}
if (typeof global.DOMMatrix === 'undefined') {
    global.DOMMatrix = class DOMMatrix {};
}
if (typeof global.ImageData === 'undefined') {
    global.ImageData = class ImageData {};
}
if (typeof global.Path2D === 'undefined') {
    global.Path2D = class Path2D {};
}

const pdfParse = require("pdf-parse");
// ------------------------------------------------

const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
require("dotenv").config();

const mysql = require("mysql2/promise");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");


const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  HeadObjectCommand,
} = require("@aws-sdk/client-s3");

const s3Client = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});


const OpenAI = require("openai");
const { toFile } = require("openai");
const { Buffer } = require("buffer");

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

const connectionProvider = require("../mySqlConnectionStringProvider.js");
const { default: pdf } = require("pdf-parse");



const mysqlPool = mysql.createPool({
    host: process.env.MYSQL_HOST,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASS,
    database: process.env.MYSQL_DB,
    waitForConnections: true,
    connectionLimit: 10,
});



/*
========================
USER LOGIN
========================
*/
exports.userLogin = async function (req, res) {
    try {

        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).send("Email and password required");
        }

        const sql = `
      SELECT id,email,password_hash,first_name,last_name,role
      FROM users
      WHERE email = ?
      LIMIT 1
    `;

        const [rows] = await mysqlPool.execute(sql, [email]);

        if (!rows.length) {
            return res.status(404).send("User not found");
        }

        const user = rows[0];

        const valid = await bcrypt.compare(password, user.password_hash);

        if (!valid) {
            return res.status(400).send("Invalid credentials");
        }

        const payload = {
            userId: user.id,
            email: user.email,
            first_name: user.first_name,
            last_name: user.last_name,
            role: user.role
        };

        const token = jwt.sign(payload, process.env.SECRET_KEY, {
            expiresIn: "4h"
        });

        return res.status(200).json(token);

    } catch (err) {
        console.error("login error", err);
        return res.status(500).send({ error: "Internal server error" });
    }
};


/*
========================
USER CRUD OPERATIONS
========================
*/

// 1) Get All Users
// 1) Get All Users (excluding logged-in user)
exports.getUsers = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    // Extract logged-in user's ID from decoded token (set by cookieDecoder middleware)
    const loggedInUserId = req.headers.userDetails?.userId;

    if (!loggedInUserId) {
        return res.status(401).json({ message: "Unauthorized: user details missing" });
    }

    const sql = `SELECT id, first_name, last_name, email, role, createdAt 
                 FROM users 
                 WHERE id != ? 
                 ORDER BY createdAt DESC`;

    connection.query(sql, [loggedInUserId], function (err, rows) {
        if (err) {
            console.error("Get users error", err);
            res.status(500).send("Internal Server Error");
        } else {
            res.status(200).json(rows);
        }
        connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    });
};

// 2) Create New User

exports.createUser = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    const { firstName, lastName, email, role } = req.body;

    try {
        // 1. Removed 'id' and 'password_hash' from the SQL query
        const sql = `INSERT INTO users (first_name, last_name, email, role) VALUES (?, ?, ?, ?)`;
        const roleValue = role.toLowerCase() === 'admin' ? 0 : 1;
        
        // 2. Removed 'id' from the values array
        const values = [firstName, lastName, email, roleValue];

        connection.query(sql, values, function (err, result) {
            if (err) {
                if (err.code === 'ER_DUP_ENTRY') {
                    res.status(400).json({ error: "Email already exists" });
                } else {
                    console.error("Create user error:", err);
                    res.status(500).send("Internal Server Error");
                }
            } else {
                // 3. result.insertId automatically grabs the newly generated AUTO_INCREMENT integer
                res.status(201).json({ 
                    message: "User created successfully", 
                    userId: result.insertId 
                });
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Error creating user:", error);
        res.status(500).send("Internal Server Error");
        if (connection) {
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        }
    }
};
// 3) Update Existing User
exports.updateUser = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    const { id } = req.params;
    const { firstName, lastName, email, role } = req.body;
    const roleValue = role.toLowerCase() === 'admin' ? 0 : 1;

    const sql = `UPDATE users SET first_name = ?, last_name = ?, email = ?, role = ? WHERE id = ?`;

    connection.query(sql, [firstName, lastName, email, roleValue, id], function (err, result) {
        if (err) {
            console.error("Update error", err);
            res.status(500).send("Internal Server Error");
        } else if (result.affectedRows === 0) {
            res.status(404).json({ error: "User not found" });
        } else {
            res.status(200).json({ message: "User updated successfully" });
        }
        connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    });
};

// 4) Delete User
exports.deleteUser = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    if (!connection) {
        return res.status(400).send("Database connection failed");
    }

    const { id } = req.params;
    const sql = `DELETE FROM users WHERE id = ?`;

    connection.query(sql, [id], function (err, result) {
        if (err) {
            res.status(500).send("Internal Server Error");
        } else if (result.affectedRows === 0) {
            res.status(404).json({ error: "User not found" });
        } else {
            res.status(200).json({ message: "User deleted successfully" });
        }
        connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    });
};

exports.healthCheck = async function (req, res) {
    try {
        const [mysqlHealth] = await mysqlPool.execute('SELECT 1');

        // Test pool by getting a connection
        await executeSnowflakeQuery('SELECT 1');

        res.json({
            status: 'OK',
            snowflake: true,
            mysql: mysqlHealth.length > 0,
            pool: {
                active: snowflakePool.size(),
                waiting: snowflakePool.waiting()
            }
        });
    } catch (error) {
        res.status(500).json({ status: 'ERROR', message: error.message });
    }
}

/*
========================
CONVERSATION CRUD OPERATIONS
========================
*/



// 1) Create a New Conversation
exports.createConversation = async function (req, res) {
    try {
        const userId = req.headers.userDetails?.userId || req.body.userId; 
        const { title } = req.body;

        if (!userId) {
            return res.status(401).json({ error: "Unauthorized: User ID required" });
        }

        const convoTitle = title || "New Conversation";

        // 1. Insert ONLY into the conversations table
        const sql = `INSERT INTO conversations (title, created_by) VALUES (?, ?)`;
        const [result] = await mysqlPool.execute(sql, [convoTitle, userId]);

        // 2. Return the new ID directly to the frontend
        res.status(201).json({ 
            message: "Conversation created", 
            conversationId: result.insertId,
            title: convoTitle
        });
    } catch (err) {
        console.error("Create conversation error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
};

// 2) Get User's Saved Conversations
exports.getConversations = async function (req, res) {
    try {
        const userId = req.headers.userDetails?.userId || req.query.userId;
     

        if (!userId) {
            return res.status(401).json({ error: "Unauthorized: User ID required" });
        }

        // Fetch conversations created by OR assigned to this user
        const sql = `
            SELECT DISTINCT c.id, c.title, c.createdAt 
            FROM conversations c
            LEFT JOIN conversation_assignments ca ON c.id = ca.conversation_id
            WHERE c.created_by = ? OR ca.assigned_to = ?
            ORDER BY c.createdAt DESC
        `;
        
        const [rows] = await mysqlPool.execute(sql, [userId, userId]);
        res.status(200).json(rows);
    } catch (err) {
        console.error("Get conversations error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
};

exports.getConversationMessages = async function (req, res) {
    try {
        const { conversationId } = req.params;
        const userId = req.headers.userDetails?.userId || req.query.userId;

        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        // Fetch messages ordered by creation time
        const sql = `
            SELECT id, role, content, createdAt 
            FROM InterviewMessage 
            WHERE conversation_id = ? 
            ORDER BY createdAt ASC
        `;
        const [rows] = await mysqlPool.execute(sql, [conversationId]);
        
        res.status(200).json(rows);
    } catch (err) {
        console.error("Get messages error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
};

// 3) Update Conversation Title
exports.updateConversation = async function (req, res) {
    try {
        const userId = req.headers.userDetails?.userId || req.body.userId; 
        const { id } = req.params;
        const { title } = req.body;

        if (!userId) return res.status(401).json({ error: "Unauthorized" });
        if (!title || !title.trim()) return res.status(400).json({ error: "Title is required" });

        // Security check: Only allow the creator to edit the title
        const sql = `UPDATE conversations SET title = ? WHERE id = ? AND created_by = ?`;
        const [result] = await mysqlPool.execute(sql, [title.trim(), id, userId]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Conversation not found or unauthorized" });
        }

        res.status(200).json({ message: "Conversation updated successfully" });
    } catch (err) {
        console.error("Update conversation error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
};

// 4) Delete Conversation
exports.deleteConversation = async function (req, res) {
    try {
        const userId = req.headers.userDetails?.userId; 
        const { id } = req.params;

        if (!userId) return res.status(401).json({ error: "Unauthorized" });

        // Security check: Only allow the creator to delete the conversation
        const sql = `DELETE FROM conversations WHERE id = ? AND created_by = ?`;
        const [result] = await mysqlPool.execute(sql, [id, userId]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Conversation not found or unauthorized" });
        }

        res.status(200).json({ message: "Conversation deleted successfully" });
    } catch (err) {
        console.error("Delete conversation error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
};


/*
========================
Interview Creation CRUD OPERATIONS FOR ADMIN
========================
*/

// 1. Get Personalities
exports.getPersonalities = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    try {
        const sql = `SELECT id, ai_personality, ai_personality_desc, created_at FROM personalities_info ORDER BY id ASC`;

        connection.query(sql, function (err, rows) {
            if (err) {
                console.error("Error fetching personalities:", err);
                res.status(500).send("Internal Server Error");
            } else {
                res.status(200).json(rows);
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Unexpected error fetching personalities:", error);
        res.status(500).send("Internal Server Error");
        if (connection) {
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        }
    }
};

// 2. Get All Interview Sessions (Now pulling from interview_info)
exports.getInterviews = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    const userId = req.headers.userDetails?.userId || req.query.userId;

     console.log("Fetching interviews for user ID getInterviews:", userId);

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    try {
        // 🚀 Removed s.session_id and changed table to interview_info
        const sql = `
            SELECT s.id, s.interview_name, s.prompt, s.s3_key, s.created_at, s.last_updated_at,
                   s.ai_personality_id, p.ai_personality 
            FROM interview_info s
            LEFT JOIN personalities_info p ON s.ai_personality_id = p.id
            ORDER BY s.created_at DESC
        `;

        connection.query(sql, function (err, rows) {
            if (err) {
                console.error("Error fetching interviews:", err);
                res.status(500).send("Internal Server Error");
            } else {
                res.status(200).json(rows);
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Unexpected error fetching interviews:", error);
        res.status(500).send("Internal Server Error");
        if (connection) {
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        }
    }
};

// 3. Create Interview Session (With S3 Upload, Rollback & Inline Personality Creation)
exports.createInterview = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    try {
        const { 
            interview_name, 
            ai_personality_id, 
            prompt,
            new_personality_name,
            new_personality_desc
        } = req.body;

        // Validation
        if (!interview_name) {
            if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            return res.status(400).json({ error: "Interview name is required" });
        }

        if (!ai_personality_id && !new_personality_name) {
            if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            return res.status(400).json({ error: "Must select or create an AI Personality" });
        }

        let s3Key = null;

        // --- S3 UPLOAD LOGIC ---
        if (req.file) {
            const originalName = req.file.originalname;
            s3Key = `interviews/${uuidv4()}-${encodeURIComponent(originalName.replace(/\s+/g, "_"))}`;

            await s3Client.send(
                new PutObjectCommand({
                    Bucket: process.env.S3_BUCKET,
                    Key: s3Key,
                    Body: fs.createReadStream(req.file.path),
                    ContentType: req.file.mimetype
                })
            );

            fs.unlinkSync(req.file.path);
        }

        // --- HELPER TO INSERT INTERVIEW ---
        const insertInterview = (finalPersonalityId) => {
            // 🚀 Removed session_id generation and changed table to interview_info
            const sql = `INSERT INTO interview_info (interview_name, ai_personality_id, prompt, s3_key) VALUES (?, ?, ?, ?)`;
            const values = [interview_name, parseInt(finalPersonalityId), prompt || null, s3Key];

            connection.query(sql, values, async function (err, result) {
                if (err) {
                    console.error("Create interview database error:", err);
                    // Rollback S3
                    if (s3Key) {
                        try {
                            await s3Client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: s3Key }));
                        } catch (s3Err) {
                            console.error("Failed to rollback S3 file:", s3Err);
                        }
                    }
                    res.status(500).send("Internal Server Error");
                } else {
                    res.status(201).json({
                        message: "Interview created successfully",
                        // 🚀 Removed session_id from response
                        data: { id: result.insertId, interview_name, s3_key: s3Key }
                    });
                }
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            });
        };

        // --- EXECUTION FLOW ---
        if (new_personality_name) {
            const cleanName = new_personality_name.trim();
            
            // 1. Check if it already exists (Case-Insensitive)
            const checkSql = `SELECT id FROM personalities_info WHERE LOWER(ai_personality) = LOWER(?) LIMIT 1`;
            
            connection.query(checkSql, [cleanName], function(checkErr, checkResults) {
                if (checkErr) {
                    console.error("Error checking personality:", checkErr);
                    connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                    return res.status(500).json({ error: "Database error while verifying personality" });
                }

                // 2. If it exists, rollback S3 (if file was uploaded) and return a 400 error
                if (checkResults.length > 0) {
                    if (s3Key) {
                        s3Client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: s3Key })).catch(e => console.error(e));
                    }
                    connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                    return res.status(400).json({ 
                        error: "A personality with this name already exists. Please switch to 'Select Existing'." 
                    });
                }

                // 3. If it does NOT exist, safely insert it
                const persSql = `INSERT INTO personalities_info (ai_personality, ai_personality_desc) VALUES (?, ?)`;
                connection.query(persSql, [cleanName, new_personality_desc || null], function(pErr, pResult) {
                    if (pErr) {
                        console.error("Error creating new personality:", pErr);
                        if (s3Key) s3Client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: s3Key })).catch(e => console.error(e));
                        connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                        return res.status(500).json({ error: "Failed to create new personality" });
                    }
                    
                    // Pass the newly generated ID to the interview insertion
                    insertInterview(pResult.insertId);
                });
            });
        } else {
            // User selected an existing personality from the dropdown
            insertInterview(ai_personality_id);
        }

    } catch (error) {
        console.error("Error creating interview:", error);
        if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};

// 4. Update Interview Session
exports.updateInterview = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    if (!connection) return res.status(500).send("Database connection failed");

    try {
        const { id } = req.params;
        const { interview_name, prompt, remove_file } = req.body;

        if (!interview_name) {
            if (req.file) fs.unlinkSync(req.file.path);
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            return res.status(400).json({ error: "Interview name is required" });
        }

        // 1. Fetch the existing record to check for old S3 files (🚀 Changed to interview_info)
        connection.query(`SELECT s3_key FROM interview_info WHERE id = ?`, [id], async function (err, rows) {
            if (err || rows.length === 0) {
                if (req.file) fs.unlinkSync(req.file.path);
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                return res.status(404).json({ error: "Interview not found" });
            }

            const oldS3Key = rows[0].s3_key;
            let newS3Key = oldS3Key; // Default to keeping the old key

            // 2. Handle File Changes
            if (req.file) {
                const originalName = req.file.originalname;
                newS3Key = `interviews/${uuidv4()}-${encodeURIComponent(originalName.replace(/\s+/g, "_"))}`;
                
                await s3Client.send(new PutObjectCommand({
                    Bucket: process.env.S3_BUCKET,
                    Key: newS3Key,
                    Body: fs.createReadStream(req.file.path),
                    ContentType: req.file.mimetype
                }));
                fs.unlinkSync(req.file.path);

                if (oldS3Key) {
                    s3Client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: oldS3Key })).catch(e => console.error(e));
                }
            } else if (remove_file === 'true') {
                newS3Key = null;
                if (oldS3Key) {
                    s3Client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: oldS3Key })).catch(e => console.error(e));
                }
            }

            // 3. Update the Database (🚀 Changed to interview_info)
            const updateSql = `UPDATE interview_info SET interview_name = ?, prompt = ?, s3_key = ? WHERE id = ?`;
            connection.query(updateSql, [interview_name.trim(), prompt || null, newS3Key, id], function (updateErr) {
                if (updateErr) {
                    console.error("Error updating interview:", updateErr);
                    res.status(500).json({ error: "Database update failed" });
                } else {
                    res.status(200).json({ message: "Interview updated successfully" });
                }
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            });
        });

    } catch (error) {
        console.error("Update interview error:", error);
        if (req.file) fs.unlinkSync(req.file.path);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};

// 5. Delete Interview Session
exports.deleteInterview = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    if (!connection) return res.status(500).send("Database connection failed");

    try {
        const { id } = req.params;

        // 1. Fetch S3 key before deleting row (🚀 Changed to interview_info)
        connection.query(`SELECT s3_key FROM interview_info WHERE id = ?`, [id], function (err, rows) {
            if (err || rows.length === 0) {
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                return res.status(404).json({ error: "Interview not found" });
            }

            const s3Key = rows[0].s3_key;

            // 2. Delete the row (🚀 Changed to interview_info)
            connection.query(`DELETE FROM interview_info WHERE id = ?`, [id], async function (delErr) {
                if (delErr) {
                    res.status(500).json({ error: "Failed to delete from database" });
                } else {
                    // 3. Cleanup S3 File
                    if (s3Key) {
                        try {
                            await s3Client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: s3Key }));
                        } catch (s3Err) {
                            console.error("Failed to delete S3 file during interview deletion:", s3Err);
                        }
                    }
                    res.status(200).json({ message: "Interview deleted successfully" });
                }
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            });
        });
    } catch (error) {
        console.error("Delete interview error:", error);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};

// 6. Get Current Assignments for an Interview
exports.getInterviewAssignments = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    if (!connection) return res.status(500).send("Database connection failed");

    try {
        const { id } = req.params; 
        const sql = `SELECT assigned_to FROM interview_assignments WHERE interview_id = ?`;
        
        connection.query(sql, [id], function (err, rows) {
            if (err) {
                console.error("Error fetching assignments:", err);
                res.status(500).send("Internal Server Error");
            } else {
                // Return a flat array of user IDs: [1, 4, 7]
                const assignedUserIds = rows.map(row => row.assigned_to);
                res.status(200).json(assignedUserIds);
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Unexpected error fetching assignments:", error);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};

// 7. Update Assignments (Bulk Delete & Re-insert)
exports.updateInterviewAssignments = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    if (!connection) return res.status(500).send("Database connection failed");

    try {
        const { id } = req.params; 
        const { userIds } = req.body; // Array of IDs [2, 5]
        const assignedBy = req.headers.userDetails?.userId;

        if (!assignedBy) {
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            return res.status(401).json({ error: "Unauthorized" });
        }

        // 1. Wipe old assignments for this specific interview
        const deleteSql = `DELETE FROM interview_assignments WHERE interview_id = ?`;
        
        connection.query(deleteSql, [id], function (delErr) {
            if (delErr) {
                console.error("Error deleting old assignments:", delErr);
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                return res.status(500).json({ error: "Failed to update assignments" });
            }

            // 2. If the user unchecked everyone, we are done
            if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
                return res.status(200).json({ message: "Assignments cleared successfully" });
            }

            // 3. Bulk insert the new assignments
            const insertSql = `INSERT INTO interview_assignments (interview_id, assigned_to, assigned_by) VALUES ?`;
            const values = userIds.map(userId => [id, userId, assignedBy]);

            connection.query(insertSql, [values], function (insErr) {
                if (insErr) {
                    console.error("Error inserting new assignments:", insErr);
                    res.status(500).json({ error: "Failed to assign users" });
                } else {
                    res.status(200).json({ message: "Assignments updated successfully" });
                }
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            });
        });

    } catch (error) {
        console.error("Unexpected error updating assignments:", error);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};


/*
========================
Interview Information FOR USERS
========================
*/


// Get Assigned Interviews for a Specific User (with assigner details)
exports.getInterviewsForUsers = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    
    // Extract the logged-in user's ID
    const userId = req.headers.userDetails?.userId || req.query.userId;

    console.log("Fetching assigned interviews for user ID:", userId);

    if (!connection) {
        return res.status(500).send("Database connection failed");
    }

    if (!userId) {
        connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        return res.status(401).json({ error: "Unauthorized: User ID missing" });
    }

    try {
        // 🚀 JOIN interview_info, personalities_info, interview_assignments, and users
        const sql = `
            SELECT 
                i.id, i.interview_name, i.prompt, i.s3_key, i.created_at, i.last_updated_at,
                i.ai_personality_id, p.ai_personality,
                a.assigned_at,
                u.first_name AS assigner_first_name, u.last_name AS assigner_last_name
            FROM interview_info i
            LEFT JOIN personalities_info p ON i.ai_personality_id = p.id
            JOIN interview_assignments a ON a.interview_id = i.id
            LEFT JOIN users u ON a.assigned_by = u.id
            WHERE a.assigned_to = ?
            ORDER BY a.assigned_at DESC
        `;

        connection.query(sql, [userId], function (err, rows) {
            if (err) {
                console.error("Error fetching assigned interviews:", err);
                res.status(500).send("Internal Server Error");
            } else {
                res.status(200).json(rows);
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Unexpected error fetching assigned interviews:", error);
        res.status(500).send("Internal Server Error");
        if (connection) {
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        }
    }
};

/*
=========================================
INTERVIEW EXECUTION / LIVE CHAT ROUTES
=========================================
*/

// 1. Get Interviews for the Chat Dropdown (Smart filtering by Role/Assignment)
exports.getUserInterviews = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    if (!connection) return res.status(500).send("Database connection failed");

    try {
        // Grab user details from your cookieDecoder middleware
        const userId = req.headers.userDetails?.userId;
        const role = req.headers.userDetails?.role; // 0 = Admin, 1 = User

        let sql;
        let params = [];

        // If Admin, show ALL interview templates. If User, show ONLY assigned templates.
        if (role === 0) {
            sql = `
                SELECT i.id AS interview_id, i.interview_name, i.prompt, 
                       p.ai_personality, p.ai_personality_desc 
                FROM interview_info i
                JOIN personalities_info p ON i.ai_personality_id = p.id
                ORDER BY i.created_at DESC
            `;
        } else {
            sql = `
                SELECT i.id AS interview_id, i.interview_name, i.prompt, 
                       p.ai_personality, p.ai_personality_desc 
                FROM interview_info i
                JOIN personalities_info p ON i.ai_personality_id = p.id
                JOIN interview_assignments a ON a.interview_id = i.id
                WHERE a.assigned_to = ?
                ORDER BY i.created_at DESC
            `;
            params = [userId];
        }

        connection.query(sql, params, function (err, rows) {
            if (err) {
                console.error("Error fetching user interviews:", err);
                res.status(500).send("Internal Server Error");
            } else {
                res.status(200).json(rows);
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Unexpected error fetching user interviews:", error);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};

// 2. Start a Live Interview Session (Generates the UUID)
exports.startInterviewSession = async function (req, res) {
    const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
    if (!connection) return res.status(500).send("Database connection failed");

    try {
        const userId = req.headers.userDetails?.userId;
        const { interview_id } = req.body;

        if (!userId || !interview_id) {
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            return res.status(400).json({ error: "User ID and Interview ID are required" });
        }

        // Generate the secure UUID for the live session
        const sessionId = uuidv4(); 
        
        // Insert into the new interview_sessions table
        const sql = `INSERT INTO interview_sessions (id, interview_id, user_id) VALUES (?, ?, ?)`;
        
        connection.query(sql, [sessionId, interview_id, userId], function (err) {
            if (err) {
                console.error("Error starting interview session:", err);
                res.status(500).send("Internal Server Error");
            } else {
                // Send the generated sessionId back to the frontend so it can connect to the WebSocket!
                res.status(201).json({ 
                    message: "Interview Session Started", 
                    sessionId: sessionId 
                });
            }
            connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
        });
    } catch (error) {
        console.error("Unexpected error starting session:", error);
        res.status(500).send("Internal Server Error");
        if (connection) connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
    }
};


/*
=========================================
REAL-TIME INTERVIEW PIPELINE (WEBSOCKETS)
=========================================
*/

// --- Helper: Audio Converter ---
function pcm16ToWav(pcmBuffer, sampleRate = 16000) {
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;

    const wavHeader = Buffer.alloc(44);
    wavHeader.write("RIFF", 0);
    wavHeader.writeUInt32LE(36 + pcmBuffer.length, 4);
    wavHeader.write("WAVE", 8);
    wavHeader.write("fmt ", 12);
    wavHeader.writeUInt32LE(16, 16); 
    wavHeader.writeUInt16LE(1, 20);  
    wavHeader.writeUInt16LE(numChannels, 22);
    wavHeader.writeUInt32LE(sampleRate, 24);
    wavHeader.writeUInt32LE(byteRate, 28);
    wavHeader.writeUInt16LE(blockAlign, 32);
    wavHeader.writeUInt16LE(bitsPerSample, 34);
    wavHeader.write("data", 36);
    wavHeader.writeUInt32LE(pcmBuffer.length, 40);

    return Buffer.concat([wavHeader, pcmBuffer]);
}

// --- Helper: Fetch and Parse PDF from S3 ---
async function getPdfContextFromS3(s3Key) {
    if (!s3Key) return "";
    try {
        const response = await s3Client.send(new GetObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: s3Key
        }));
        
        // Convert the readable stream from S3 into a Buffer
        const streamToBuffer = (stream) =>
            new Promise((resolve, reject) => {
                const chunks = [];
                stream.on("data", (chunk) => chunks.push(chunk));
                stream.on("error", reject);
                stream.on("end", () => resolve(Buffer.concat(chunks)));
            });

        const pdfBuffer = await streamToBuffer(response.Body);
        
        // Extract text from the PDF buffer
        const pdfData = await pdfParse(pdfBuffer);
        return pdfData.text;
    } catch (error) {
        console.error("Error fetching or parsing PDF from S3:", error);
        return ""; // If it fails, fail gracefully and return empty context
    }
}


// --- Helper: Prompt Builder ---
function productMentioned(conversation, productKeywords) {
    const texts = [];
    for (const msg of conversation) {
        if (typeof msg === "object" && msg.role === "user") {
            texts.push(msg.content || "");
        } else if (typeof msg === "string") {
            texts.push(msg);
        }
    }
    const convoText = texts.join(" ").toLowerCase();
    return productKeywords.some((k) => convoText.includes(k.toLowerCase()));
}



function buildBuyerSystemPrompt(buyerPersonality, buyerDesc, customPrompt, pdfContext, conversation) {
    const productKeywords = ["smartcrm", "crm", "sales"];
    const hasProductContext = productMentioned(conversation, productKeywords);

    console.log("Custom Prompt:", customPrompt);
    console.log(pdfContext ? "PDF Context is provided." : "No PDF Context provided.");

    // 1. Establish Base Role
    let basePrompt = `You are playing the role of a buyer in a sales roleplay simulation.

Buyer Personality: ${buyerPersonality}
Personality Details: ${buyerDesc}

`;

    // 2. Inject Custom Scenario Instructions
    if (customPrompt) {
        basePrompt += `Custom Instructions for this Scenario:\n${customPrompt}\n\n`;
    }

    // 3. Inject PDF Reference Data
    if (pdfContext) {
        basePrompt += `Reference Document / Context (Use this as your source of truth for the company, product, or scenario):\n${pdfContext}\n\n`;
    }

    // 4. Enforce Pacing Rules
    if (!hasProductContext) {
        basePrompt += `STRICT RULES:
- The sales rep has NOT introduced the product or purpose of the call clearly yet.
- DO NOT mention the specific product, features, or context details prematurely. 
- Respond politely but stay strictly in character, asking the rep to explain the purpose of the call.`;
    } else {
        basePrompt += `RULES:
- Ask questions and respond based ONLY on what the sales rep has explained and your provided context/documents.
- Do NOT invent features outside of the provided reference document.
- Stay strictly in character as the ${buyerPersonality}.`;
    }

    return basePrompt;
}

// --- Helper: DB Promisifiers ---
const fetchSessionContext = (connection, sessionId) => {
    return new Promise((resolve, reject) => {
        // 🚀 UPDATED: Grabbing i.prompt and i.s3_key
        const sql = `
            SELECT i.prompt as customPrompt, i.s3_key, 
                   p.ai_personality as personalityName, p.ai_personality_desc as personalityDesc
            FROM interview_sessions s
            JOIN interview_info i ON s.interview_id = i.id
            JOIN personalities_info p ON i.ai_personality_id = p.id
            WHERE s.id = ?
        `;
        connection.query(sql, [sessionId], (err, rows) => {
            if (err) reject(err);
            else resolve(rows[0]);
        });
    });
};

const saveChatMessage = (connection, sessionId, role, content) => {
    return new Promise((resolve, reject) => {
        const sql = `INSERT INTO interview_message (session_id, role, content) VALUES (?, ?, ?)`;
        connection.query(sql, [sessionId, role, content], (err, result) => {
            if (err) reject(err);
            else resolve(result);
        });
    });
};

// --- MAIN AI PIPELINE ---
async function runInterviewPipeline({ audio, textInput, ws, conversation, sessionId, connection }) {
    try {
        let userText = textInput;

        // 1. STT (Speech-to-Text) if audio exists
        if (audio) {
            const wavBuffer = pcm16ToWav(audio, 16000);
            const file = await toFile(wavBuffer, "audio.wav", { type: "audio/wav" });

            const transcription = await openai.audio.transcriptions.create({
                file: file,
                model: "whisper-1",
            });
            userText = transcription.text;
        }

        // 2. Save User Message to DB
        await saveChatMessage(connection, sessionId, "user", userText);

        if (audio && ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "user_text", data: userText }));
        }

        conversation.push({ role: "user", content: userText });

        // 3. Fetch Dynamic Context from DB using the Session ID
        const sessionContext = await fetchSessionContext(connection, sessionId);
        if (!sessionContext) {
            throw new Error("Invalid Session ID: Could not find interview context.");
        }

        // 🚀 4. Fetch and Parse PDF Context (If S3 Key exists)
        let pdfContext = "";
        if (sessionContext.s3_key) {
            pdfContext = await getPdfContextFromS3(sessionContext.s3_key);
        }

        // 5. Memory Context Injection
        const priorHistory = conversation.slice(0, -1)
            .map((m) => `${m.role === "user" ? "Sales Rep" : "You (Buyer)"}: ${m.content}`)
            .join("\n\n");

        const historyContext = priorHistory.length > 0
            ? `\n\n--- PREVIOUS CONVERSATION HISTORY ---\n${priorHistory}\n-----------------------------------\n\nINSTRUCTION: Review the past conversation above, but respond ONLY to the Sales Rep's latest message.`
            : "";

        // 🚀 Pass customPrompt and pdfContext to the builder
        const systemPrompt = buildBuyerSystemPrompt(
            sessionContext.personalityName,
            sessionContext.personalityDesc,
            sessionContext.customPrompt,
            pdfContext,
            conversation
        ) + historyContext;

        const messages = [
            { role: "system", content: systemPrompt },
            { role: "user", content: userText },
        ];

        // 6. NATIVE MULTIMODAL STREAMING 
        const stream = await openai.chat.completions.create({
            model: "gpt-4o-audio-preview",
            messages,
            modalities: ["text", "audio"],
            audio: { voice: "alloy", format: "pcm16" },
            stream: true,
        });

        let assistantText = "";

        // 7. Intercept both streams (Text JSON + Binary Audio)
        for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta;
            if (!delta) continue;

            const textDelta = delta.content || delta.audio?.transcript;
            if (textDelta) {
                assistantText += textDelta;
                if (ws.readyState === ws.OPEN) {
                    ws.send(JSON.stringify({ type: "assistant_text_delta", data: textDelta }));
                }
            }

            if (delta.audio?.data) {
                const audioBuffer = Buffer.from(delta.audio.data, "base64");
                if (ws.readyState === ws.OPEN) {
                    ws.send(audioBuffer, { binary: true });
                }
            }
        }

        if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "assistant_stream_end" }));
        }

        // 8. Save AI Assistant Message to DB
        await saveChatMessage(connection, sessionId, "assistant", assistantText);

    } catch (error) {
        console.error("Pipeline Error:", error);
        if (ws && ws.readyState === ws.OPEN) {
            ws.send(
                JSON.stringify({
                    type: "error",
                    message: "The AI encountered an error processing your request.",
                })
            );
        }
    }
}

exports.handleWebSocketConnection = function (ws) {
    let audioChunks = [];

    ws.on("message", async (data, isBinary) => {
        if (isBinary) {
            audioChunks.push(Buffer.from(data));
            return;
        }

        const msg = JSON.parse(data.toString());
        // Relying strictly on the sessionId to gather context from the database
        const sessionId = msg.sessionId || msg.conversationId; 

        if (msg.type === "audio_end" || msg.type === "text_input") {
            const audio = msg.type === "audio_end" ? Buffer.concat(audioChunks) : null;
            audioChunks = []; // Reset chunks

            // Open the database connection securely
            const connection = connectionProvider.mysqlConnectionStringProvider.getMysqlConnection();
            
            if (!connection) {
                if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "error", message: "Database connection failed" }));
                return;
            }

            try {
                await runInterviewPipeline({
                    audio,
                    textInput: msg.type === "text_input" ? msg.text : null,
                    ws,
                    conversation: msg.conversation || [],
                    sessionId: sessionId,
                    connection: connection // Inject your DB provider
                });
            } finally {
                // Ensure connection is closed cleanly when pipeline completes or fails
                connectionProvider.mysqlConnectionStringProvider.closeMysqlConnection(connection);
            }
        }

        if (msg.type === "audio_end_transcribe_only") {
            audioChunks = [];
        }
    });

    ws.on("close", () => {
        console.log("WebSocket disconnected");
        audioChunks = [];
    });
};