// server.js

require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const app = express();

// --- 1. Middleware ---
app.use(express.json()); // Body parser for JSON requests
app.use(express.static(path.join(__dirname, 'public'))); // Serve static frontend files

// --- 2. Database Connection Pool ---
const dbPool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Test DB connection
dbPool.getConnection()
    .then(connection => {
        console.log("MySQL connection successful!");
        connection.release();
    })
    .catch(err => {
        console.error("MySQL connection failed:", err.stack);
    });

// --- 3. JWT Authentication Middleware ---
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (token == null) return res.sendStatus(401); // Unauthorized

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
        if (err) return res.sendStatus(403); // Forbidden (e.g., expired token)
        req.user = user; // user will contain { id: user_id }
        next();
    });
};


// ----------------------------------------------------
// --- 4. API Routes: Users & Authentication ---
// ----------------------------------------------------

// POST /api/register
app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body;
    if (!username || !email || !password) {
        return res.status(400).send({ message: "All fields are required." });
    }
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const [result] = await dbPool.execute(
            'INSERT INTO users (username, email, password) VALUES (?, ?, ?)',
            [username, email, hashedPassword]
        );
        res.status(201).send({ message: "User registered successfully", userId: result.insertId });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).send({ message: "Username or Email already exists." });
        }
        console.error(error);
        res.status(500).send({ message: "Server error during registration." });
    }
});

// POST /api/login
app.post('/api/login', async (req, res) => {
    const { username: loginIdentifier, password } = req.body; 

    if (!loginIdentifier || !password) {
        return res.status(400).send({ message: "Username/Email and password are required." });
    }

    try {
        const [rows] = await dbPool.execute(
            `SELECT id, password FROM users 
             WHERE username = ? OR email = ?`,
            [loginIdentifier, loginIdentifier]
        );
        const user = rows[0];

        if (!user) {
            return res.status(400).send({ message: "Invalid username or password." });
        }

        const passwordMatch = await bcrypt.compare(password, user.password);

        if (!passwordMatch) {
            return res.status(400).send({ message: "Invalid username or password." });
        }

        const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
        
        res.json({ 
            message: "Login successful",
            token: token, 
            userId: user.id 
        });

    } catch (error) {
        console.error("Server error during login:", error);
        res.status(500).send({ message: "Server error during login." });
    }
});

// GET /api/profile/:userId - FIXED AND UPDATED
app.get('/api/profile/:userId', async (req, res) => {
    try {
        // 1. Get User Details
        const [userRows] = await dbPool.execute(
            'SELECT id, username, email, bio, created_at FROM users WHERE id = ?',
            [req.params.userId]
        );
        if (userRows.length === 0) return res.status(404).send({ message: "User not found." });
        const user = userRows[0];

        // 2. Execute COUNT queries concurrently (faster)
        const [postCountRows, followerCountRows, followingCountRows] = await Promise.all([
            dbPool.execute('SELECT COUNT(*) as postCount FROM posts WHERE user_id = ?', [req.params.userId]),
            dbPool.execute('SELECT COUNT(*) as followerCount FROM followers WHERE following_id = ?', [req.params.userId]),
            dbPool.execute('SELECT COUNT(*) as followingCount FROM followers WHERE follower_id = ?', [req.params.userId])
        ]);

        // Access the count from the first element of the result array (index 0)
        res.json({
            ...user,
            postCount: postCountRows[0][0].postCount, // Access [0][0] for count result
            followerCount: followerCountRows[0][0].followerCount,
            followingCount: followingCountRows[0][0].followingCount,
        });

    } catch (error) {
        // 🚨 CRITICAL: Log the actual error to the console for debugging
        console.error("Server error fetching profile:", error.message || error);
        // Ensure to send a 500 error response to the client
        res.status(500).send({ message: "Server error fetching profile." });
    }
});


// ----------------------------------------------------
// --- 5. API Routes: Posts, Comments, Likes ---
// ----------------------------------------------------

// POST /api/posts - CREATE POST (Protected)
app.post('/api/posts', authenticateToken, async (req, res) => {
    const { content } = req.body;
    if (!content) return res.status(400).send({ message: "Content is required." });
    try {
        const [result] = await dbPool.execute(
            'INSERT INTO posts (user_id, content) VALUES (?, ?)',
            [req.user.id, content]
        );
        res.status(201).send({ message: "Post created!", postId: result.insertId });
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error creating post." });
    }
});

// GET /api/posts - GET FEED (Optional: can be unprotected)
app.get('/api/posts', async (req, res) => {
    try {
       const [posts] = await dbPool.execute(`
            SELECT 
                p.id, p.content, p.created_at, u.username, u.id as user_id, 
                (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as like_count,
                (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comment_count /* 👈 ADDED */
            FROM posts p
            JOIN users u ON p.user_id = u.id
            ORDER BY p.created_at DESC
        `);
        res.json(posts);
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error fetching posts." });
    }
});

// GET /api/user/likes - New Protected GET route to check user's likes
app.get('/api/user/likes', authenticateToken, async (req, res) => {
    try {
        const [likes] = await dbPool.execute(
            'SELECT post_id FROM likes WHERE user_id = ?',
            [req.user.id]
        );
        res.json(likes.map(like => like.post_id));
    } catch (error) {
        console.error("Error fetching user likes:", error);
        res.status(500).send({ message: "Error fetching user likes." });
    }
});

// GET /api/posts/user/:userId - Dedicated route for a specific user's posts
app.get('/api/posts/user/:userId', async (req, res) => {
    try {
        const targetUserId = req.params.userId;
        
        const [posts] = await dbPool.execute(`
            SELECT 
                p.id, p.content, p.created_at, u.username, u.id as user_id, 
                (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as like_count
            FROM posts p
            JOIN users u ON p.user_id = u.id
            WHERE u.id = ? 
            ORDER BY p.created_at DESC
        `, [targetUserId]);
        
        res.json(posts);
    } catch (error) {
        console.error("Server error fetching user posts:", error);
        res.status(500).send({ message: "Server error fetching user posts." });
    }
});

// POST /api/posts/:postId/comment - ADD COMMENT (Protected)
app.post('/api/posts/:postId/comment', authenticateToken, async (req, res) => {
    const { content } = req.body;
    const postId = req.params.postId;
    if (!content) return res.status(400).send({ message: "Comment content is required." });
    try {
        await dbPool.execute(
            'INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)',
            [postId, req.user.id, content]
        );
        res.status(201).send({ message: "Comment added." });
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error adding comment." });
    }
});

// GET /api/posts/:postId/comments - GET COMMENTS
app.get('/api/posts/:postId/comments', async (req, res) => {
    try {
        const [comments] = await dbPool.execute(`
            SELECT c.content, c.created_at, u.username, u.id as user_id
            FROM comments c
            JOIN users u ON c.user_id = u.id
            WHERE c.post_id = ?
            ORDER BY c.created_at ASC
        `, [req.params.postId]);
        res.json(comments);
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error fetching comments." });
    }
});

// POST /api/posts/:postId/like - LIKE/UNLIKE (Protected)
app.post('/api/posts/:postId/like', authenticateToken, async (req, res) => {
    const postId = req.params.postId;
    const userId = req.user.id;
    try {
        const [existing] = await dbPool.execute(
            'SELECT * FROM likes WHERE post_id = ? AND user_id = ?',
            [postId, userId]
        );

        if (existing.length > 0) {
            await dbPool.execute(
                'DELETE FROM likes WHERE post_id = ? AND user_id = ?',
                [postId, userId]
            );
            res.json({ message: "Post unliked.", liked: false });
        } else {
            await dbPool.execute(
                'INSERT INTO likes (post_id, user_id) VALUES (?, ?)',
                [postId, userId]
            );
            res.json({ message: "Post liked.", liked: true });
        }

    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error handling like." });
    }
});


// ----------------------------------------------------
// --- 6. API Routes: Follow System ---
// ----------------------------------------------------

// POST /api/users/:targetId/follow - FOLLOW/UNFOLLOW (Protected)
app.post('/api/users/:targetId/follow', authenticateToken, async (req, res) => {
    const followerId = req.user.id;
    const followingId = req.params.targetId;

    if (followerId == followingId) {
        return res.status(400).send({ message: "Cannot follow yourself." });
    }

    try {
        const [existing] = await dbPool.execute(
            'SELECT * FROM followers WHERE follower_id = ? AND following_id = ?',
            [followerId, followingId]
        );

        if (existing.length > 0) {
            await dbPool.execute(
                'DELETE FROM followers WHERE follower_id = ? AND following_id = ?',
                [followerId, followingId]
            );
            res.json({ message: "User unfollowed.", following: false });
        } else {
            await dbPool.execute(
                'INSERT INTO followers (follower_id, following_id) VALUES (?, ?)',
                [followerId, followingId]
            );
            res.json({ message: "User followed.", following: true });
        }

    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error handling follow." });
    }
});


function setupBioEditing(initialBio) {
    const bioElement = document.getElementById('profile-bio');
    const editBtn = document.getElementById('edit-bio-btn');

    // Only show button if viewing own profile
    if (currentUserId == targetUserId) {
        editBtn.style.display = 'inline-block';

        editBtn.addEventListener('click', () => {
            if (editBtn.textContent === 'Edit Bio') {
                // Switch to edit mode
                bioElement.contentEditable = 'true';
                bioElement.focus();
                editBtn.textContent = 'Save Bio';
                editBtn.classList.add('primary-btn');
            } else {
                // Save mode
                const newBio = bioElement.textContent;

                fetch(`${API_BASE}/profile/bio`, {
                    method: 'PUT',
                    headers: { 
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${getAuthToken()}`
                    },
                    body: JSON.stringify({ bio: newBio })
                }).then(res => {
                    if (res.ok) {
                        // Switch back to view mode
                        bioElement.contentEditable = 'false';
                        editBtn.textContent = 'Edit Bio';
                        editBtn.classList.remove('primary-btn');
                        alert("Bio saved!");
                    } else {
                        alert("Failed to save bio.");
                    }
                });
            }
        });
    }

    // Initialize bio content
    bioElement.textContent = initialBio || 'No bio yet. Click Edit Bio to set one.';
}


// PUT /api/profile/bio - UPDATE USER BIO
app.put('/api/profile/bio', authenticateToken, async (req, res) => {
    const { bio } = req.body;
    const userId = req.user.id;
    
    if (!bio) {
        // Allow empty bio to clear it, but prevent crash if body is empty
        return res.status(400).send({ message: "Bio content is required in the request body." });
    }
    
    try {
        await dbPool.execute(
            'UPDATE users SET bio = ? WHERE id = ?',
            [bio.substring(0, 255), userId] // Truncate bio to prevent database error (assuming TEXT field is limited, though usually large)
        );
        res.json({ message: "Bio updated successfully." });
    } catch (error) {
        console.error("Error updating bio:", error);
        res.status(500).send({ message: "Server error updating bio." });
    }
});

// DELETE /api/posts/:postId
app.delete('/api/posts/:postId', authenticateToken, async (req, res) => {
    const postId = req.params.postId;
    const userId = req.user.id; // User ID from the JWT token

    try {
        // First, verify the post exists AND belongs to the authenticated user
        const [result] = await dbPool.execute(
            'DELETE FROM posts WHERE id = ? AND user_id = ?',
            [postId, userId]
        );

        // Check if a row was actually deleted
        if (result.affectedRows === 0) {
            // This means the post ID was wrong OR the post did not belong to the user
            return res.status(403).send({ message: "Post not found or you don't have permission to delete it." });
        }

        res.json({ message: "Post deleted successfully." });

    } catch (error) {
        console.error("Error deleting post:", error);
        res.status(500).send({ message: "Server error during deletion." });
    }
});

// PUT /api/posts/:postId
app.put('/api/posts/:postId', authenticateToken, async (req, res) => {
    const postId = req.params.postId;
    const userId = req.user.id;
    const { content } = req.body;

    if (!content || content.trim() === '') {
        return res.status(400).send({ message: "Content cannot be empty." });
    }

    try {
        // Update the post only if it belongs to the authenticated user
        const [result] = await dbPool.execute(
            'UPDATE posts SET content = ?, created_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?',
            [content, postId, userId]
        );

        if (result.affectedRows === 0) {
            return res.status(403).send({ message: "Post not found or you don't have permission to edit it." });
        }

        res.json({ message: "Post updated successfully." });

    } catch (error) {
        console.error("Error editing post:", error);
        res.status(500).send({ message: "Server error during update." });
    }
});

// ----------------------------------------------------
// --- 7. Start Server ---
// ----------------------------------------------------

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});