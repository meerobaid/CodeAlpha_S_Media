const API_BASE = 'http://localhost:3000/api';

// DOM Elements
const authSection = document.getElementById('auth-section');
const newPostSection = document.getElementById('new-post-section');
const authForm = document.getElementById('auth-form');
const authEmail = document.getElementById('auth-email');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authToggleText = document.getElementById('auth-toggle-text');
const authMessage = document.getElementById('auth-message');
const newPostForm = document.getElementById('new-post-form');
const postsContainer = document.getElementById('posts-container');
const logoutBtn = document.getElementById('logout-btn');
const loginLink = document.getElementById('login-link');
const profileLink = document.getElementById('profile-link');

let isRegisterMode = false;

// --- 1. Utility Functions ---

function getAuthToken() {
    return localStorage.getItem('token');
}

function getUserId() {
    // NOTE: In a real app, this should be decoded from the JWT for security.
    // For simplicity, we store it separately here.
    return localStorage.getItem('userId');
}

function updateUI() {
    const token = getAuthToken();
    const userId = getUserId();

    if (token) {
        // Logged In
        authSection.style.display = 'none';
        newPostSection.style.display = 'block';
        logoutBtn.style.display = 'block';
        loginLink.style.display = 'none';
        profileLink.style.display = 'block';
        profileLink.href = `/profile.html?id=${userId}`; // Link to the user's profile
    } else {
        // Logged Out
        authSection.style.display = 'block';
        newPostSection.style.display = 'none';
        logoutBtn.style.display = 'none';
        loginLink.style.display = 'block';
        profileLink.style.display = 'none';
    }
    fetchPosts();
}

function formatTime(timestamp) {
    const now = new Date();
    const then = new Date(timestamp);
    const diff = now - then;
    const minutes = Math.floor(diff / (1000 * 60));
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));

    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 30) return `${days}d ago`;
    return then.toLocaleDateString();
}

// --- 2. Post Rendering ---

// Modify the function signature to accept isLiked

function renderPost(post, isLiked = false) { 
    const currentUserId = getUserId(); // Get the ID of the logged-in user
    const isOwner = currentUserId && (currentUserId == post.user_id); // Check ownership

    const postDiv = document.createElement('div');
    postDiv.className = 'post';
    postDiv.dataset.postId = post.id;
    
    // Determine the initial class for the like button
    const likeButtonClass = isLiked ? 'action-btn like-btn liked' : 'action-btn like-btn';
    
    // Post Content is now wrapped in a container for editing
    const postContentHTML = `
        <p class="post-content" data-post-id="${post.id}">${post.content}</p>
        <textarea id="edit-textarea-${post.id}" class="edit-textarea" style="display:none; width:100%; height:100px; margin-bottom:10px;">${post.content}</textarea>
    `;

    const ownerButtons = isOwner ? `
        <div class="owner-options" style="margin-left: auto;">
            <button class="action-btn edit-btn" data-post-id="${post.id}">Edit</button>
            <button class="action-btn delete-btn" data-post-id="${post.id}" style="color: #dc3545;">Delete</button>
            <button class="primary-btn save-btn" data-post-id="${post.id}" style="display:none; margin-left: 10px;">Save</button>
        </div>
    ` : '';

    postDiv.innerHTML = `
        <div class="post-header" style="display: flex; justify-content: space-between; align-items: center;">
            <div>
                <a href="profile.html?id=${post.user_id}" class="post-user">${post.username}</a>
                <span class="post-timestamp">${formatTime(post.created_at)}</span>
            </div>
            ${ownerButtons}
        </div>
        ${postContentHTML}
        <div class="post-actions">
            <button class="${likeButtonClass}" data-post-id="${post.id}">
                ❤️ Like (<span class="like-count">${post.like_count}</span>)
            </button>
            <button class="action-btn comment-btn" data-post-id="${post.id}">
                💬 Comment (<span class="comment-count">${post.comment_count || 0}</span>)
            </button>
        </div>
        <div class="comments-section" style="margin-top: 15px; display: none;">
        </div>
    `;
    postsContainer.appendChild(postDiv);
}


//Edit Handle

function handleEdit(e) {
    const postId = e.currentTarget.dataset.postId;
    const postDiv = e.currentTarget.closest('.post');
    
    // Find all relevant elements
    const contentP = postDiv.querySelector(`.post-content[data-post-id="${postId}"]`);
    const editArea = postDiv.querySelector(`#edit-textarea-${postId}`);
    const editBtn = postDiv.querySelector('.edit-btn');
    const saveBtn = postDiv.querySelector('.save-btn');

    // Toggle visibility
    contentP.style.display = 'none';
    editArea.style.display = 'block';
    editBtn.style.display = 'none';
    saveBtn.style.display = 'inline-block';
}

//Delete Handle

async function handleDelete(e) {
    const postId = e.currentTarget.dataset.postId;
    const token = getAuthToken();
    
    // 🚨 CRITICAL FIX: Ensure the postElement is found directly from the button click
    const postElementToRemove = e.currentTarget.closest('.post'); 

    if (!confirm("Are you sure you want to delete this post?")) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/posts/${postId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (response.ok) {
            // SUCCESS PATH
            
            // 1. Remove the post element from the DOM instantly, ONLY if found.
            if (postElementToRemove) {
                postElementToRemove.remove();
            } else {
                // Fallback: If for some reason we lost the reference, reload the feed
                fetchPosts(); 
            }
            
            // 2. Show success message
           showNotification("Post successfully deleted! 🗑️", true);
            
            return; // Clean exit

        } else {
            // FAILURE PATH
            const data = await response.json();
            showNotification(`Failed to delete post: ${data.message || 'Permission denied.'}`, false);
        }

    } catch (error) {
        // This catches the persistent phantom error.
        console.error('CRITICAL PHANTOM ERROR CAUGHT (handleDelete):', error);
        showNotification("An unexpected error occurred during deletion.", false);
    }
}  

//Save Handle

async function handleSave(e) {
    e.preventDefault();
    const postId = e.currentTarget.dataset.postId;
    const token = getAuthToken();
    
    // Find parent post element safely
    const postDiv = e.currentTarget.closest('.post');
    
    // Find all necessary elements using optional chaining (?) and null checks
    const editArea = postDiv?.querySelector(`#edit-textarea-${postId}`);
    const contentP = postDiv?.querySelector(`.post-content[data-post-id="${postId}"]`);
    const editBtn = postDiv?.querySelector('.edit-btn');
    const saveBtn = e.currentTarget; // This is always the save button

    if (!editArea || !contentP || !editBtn) {
        console.error("Missing required elements in handleSave: Cannot transition UI.");
        showNotification("UI Error: Cannot find post elements.", false);
        return; 
    }

    const newContent = editArea.value;

    try {
        const response = await fetch(`${API_BASE}/posts/${postId}`, {
            method: 'PUT',
            headers: { 
                'Content-Type': 'application/json', 
                'Authorization': `Bearer ${token}` 
            },
            body: JSON.stringify({ content: newContent })
        });

        if (response.ok) {
            // SUCCESS PATH
            
            // 1. Update the display and content
            contentP.textContent = newContent;

            // 2. Switch back to view mode (This is where the error was occurring)
            contentP.style.display = 'block';
            editArea.style.display = 'none';
            editBtn.style.display = 'inline-block';
            saveBtn.style.display = 'none'; 
            
            showNotification("Post updated successfully! ✨", true);
            return; // Clean exit

        } else {
            // FAILURE PATH
            const data = await response.json();
            showNotification(`Failed to update post: ${data.message}`, false);
        }

    } catch (error) {
        // This catches the *only* error we could not previously suppress.
        console.error('CRITICAL PHANTOM ERROR CAUGHT:', error);
        showNotification("An unexpected error occurred during update.", false);
    }
}

//Fetch Posts
async function fetchPosts() {
    postsContainer.innerHTML = '<p id="loading-message">Loading posts...</p>';
    const token = getAuthToken(); // Get the current user's token

    try {
        // --- 1. Fetch Posts ---
        const response = await fetch(`${API_BASE}/posts`);
        const posts = await response.json();
        
        // --- 2. Fetch User Likes (if logged in) ---
        let likedPostIds = [];
        if (token) {
            try {
                const likesResponse = await fetch(`${API_BASE}/user/likes`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                // likedPostIds will be an array of post IDs like [1, 5, 8]
                likedPostIds = await likesResponse.json(); 
            } catch (e) {
                console.warn("Could not fetch user likes for styling.");
            }
        }

        postsContainer.innerHTML = '';
        if (posts.length === 0) {
            postsContainer.innerHTML = '<p>No posts yet. Be the first to post!</p>';
            return;
        }

        // --- 3. Render Posts with Like Status ---
        posts.forEach(post => {
            const isLiked = likedPostIds.includes(post.id);
            renderPost(post, isLiked); // Pass the status to renderPost
        });

        // --- 4. Attach Event Listeners ---
        document.querySelectorAll('.like-btn').forEach(btn => {
            btn.addEventListener('click', handleLike);
        });
        document.querySelectorAll('.comment-btn').forEach(btn => {
            btn.addEventListener('click', toggleComments);
        });
        // ADDED: Listeners for Edit, Delete, and Save
    document.querySelectorAll('.edit-btn').forEach(btn => {
        btn.addEventListener('click', handleEdit);
    });
    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', handleDelete);
    });
    document.querySelectorAll('.save-btn').forEach(btn => {
        btn.addEventListener('click', handleSave);
    });

    } catch (error) {
        console.error('Error fetching posts:', error);
        postsContainer.innerHTML = '<p class="error-text">Failed to load posts. Is the server running?</p>';
    }
}

// --- 3. Event Handlers (Authentication) ---

document.getElementById('toggle-register').addEventListener('click', (e) => {
    e.preventDefault();
    isRegisterMode = !isRegisterMode;
    authEmail.style.display = isRegisterMode ? 'block' : 'none';
    authSubmitBtn.textContent = isRegisterMode ? 'Register' : 'Login';
    authToggleText.innerHTML = isRegisterMode 
        ? 'Already have an account? <a href="#" id="toggle-register">Login</a>' 
        : "Don't have an account? <a href='#' id='toggle-register'>Register</a>";
    document.getElementById('toggle-register').addEventListener('click', (e) => {
        e.preventDefault(); 
        isRegisterMode = !isRegisterMode; // Re-toggle logic
        updateAuthFormUI();
    });
    authMessage.textContent = ''; // Clear message on toggle
});

function updateAuthFormUI() {
    authEmail.style.display = isRegisterMode ? 'block' : 'none';
    authSubmitBtn.textContent = isRegisterMode ? 'Register' : 'Login';
    authToggleText.innerHTML = isRegisterMode 
        ? 'Already have an account? <a href="#" id="toggle-login">Login</a>' 
        : "Don't have an account? <a href='#' id='toggle-register'>Register</a>";
    // Need to re-attach the event listeners for the new links
    document.getElementById('toggle-register')?.addEventListener('click', (e) => {
        e.preventDefault(); 
        isRegisterMode = true; 
        updateAuthFormUI();
    });
    document.getElementById('toggle-login')?.addEventListener('click', (e) => {
        e.preventDefault(); 
        isRegisterMode = false; 
        updateAuthFormUI();
    });
    authMessage.textContent = ''; // Clear message on toggle
}
// Initial call to set up listeners for the default state
updateAuthFormUI();


authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authMessage.textContent = '';
    
    const username = document.getElementById('auth-username').value;
    const password = document.getElementById('auth-password').value;
    let email = authEmail.value;

    const endpoint = isRegisterMode ? `${API_BASE}/register` : `${API_BASE}/login`;
    const body = isRegisterMode ? { username, email, password } : { username, password };

    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        const data = await response.json();

        if (response.ok) {
            if (!isRegisterMode) {
                // Successful Login
                localStorage.setItem('token', data.token);
                localStorage.setItem('userId', data.userId);
                authMessage.textContent = 'Login successful!';
                authMessage.style.color = 'green';
                authForm.reset();
                setTimeout(updateUI, 500);
            } else {
                // Successful Registration
                authMessage.textContent = 'Registration successful! Please login.';
                authMessage.style.color = 'green';
                isRegisterMode = false; // Switch to login view
                updateAuthFormUI();
                authForm.reset();
            }
        } else {
            authMessage.textContent = data.message || 'An error occurred.';
            authMessage.style.color = 'red';
        }

    } catch (error) {
        console.error('Auth error:', error);
        authMessage.textContent = 'Network error. Try again.';
    }
});

logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('token');
    localStorage.removeItem('userId');
    updateUI();
});

// --- 4. Event Handlers (Posts & Interaction) ---

newPostForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = document.getElementById('post-content').value;
    const token = getAuthToken();

    if (!token) return alert("You must be logged in to post.");

    try {
        const response = await fetch(`${API_BASE}/posts`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ content })
        });

        if (response.ok) {
            newPostForm.reset();
            fetchPosts(); // Refresh feed
        } else {
            alert("Failed to create post. Token expired?");
        }
    } catch (error) {
        console.error('Error creating post:', error);
        alert("Network error creating post.");
    }
});

async function handleLike(e) {
    const likeBtn = e.currentTarget;
    const postId = likeBtn.dataset.postId;
    const token = getAuthToken();

    if (!token) return showNotification("You must be logged in to like posts.", false);

    try {
        const response = await fetch(`${API_BASE}/posts/${postId}/like`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (response.ok) {
            const data = await response.json();
            const countSpan = likeBtn.querySelector('.like-count');
            let currentCount = parseInt(countSpan.textContent);

            if (data.liked) {
                countSpan.textContent = currentCount + 1;
                likeBtn.classList.add('liked');
                showNotification("Post liked! ❤️", true);
            } else {
                countSpan.textContent = currentCount - 1;
                likeBtn.classList.remove('liked');
                showNotification("Post unliked.", true);
            }
        } else if (response.status === 401 || response.status === 403) {
            showNotification("Your session has expired. Please log in again.", false);
            localStorage.removeItem('token');
            localStorage.removeItem('userId');
            updateUI();
        }
    } catch (error) {
        console.error('Error handling like:', error);
        showNotification("Network error processing like. Try again.", false);
    }
}

async function toggleComments(e) {
    const commentBtn = e.currentTarget;
    const postId = commentBtn.dataset.postId;
    const postDiv = commentBtn.closest('.post');
    const commentsSection = postDiv.querySelector('.comments-section');

    if (commentsSection.style.display === 'block') {
        commentsSection.style.display = 'none';
        return;
    }

    commentsSection.style.display = 'block';
    commentsSection.innerHTML = '<p>Loading comments...</p>';

    try {
        const response = await fetch(`${API_BASE}/posts/${postId}/comments`);
        const comments = await response.json();

        let commentsHTML = '<h4>Comments:</h4>';
        if (comments.length === 0) {
            commentsHTML += '<p style="font-size: 0.9em; color: gray;">No comments yet.</p>';
        } else {
            comments.forEach(comment => {
                commentsHTML += `
                    <div style="border-left: 3px solid #f0f0f0; padding-left: 10px; margin-bottom: 5px;">
                        <p><strong>${comment.username}:</strong> ${comment.content}</p>
                        <span style="font-size: 0.7em; color: #888;">${formatTime(comment.created_at)}</span>
                    </div>
                `;
            });
        }

        // Add the comment form
        if (getAuthToken()) {
            commentsHTML += `
                <form class="add-comment-form" data-post-id="${postId}" style="margin-top: 10px;">
                    <textarea placeholder="Write a comment..." required style="margin-bottom: 5px;"></textarea>
                    <button type="submit" class="primary-btn" style="padding: 5px 10px;">Submit Comment</button>
                </form>
            `;
        }

        commentsSection.innerHTML = commentsHTML;
        
        // Attach event listener for the new comment form
        postDiv.querySelector('.add-comment-form')?.addEventListener('submit', handleNewComment);

    } catch (error) {
        console.error('Error fetching comments:', error);
        commentsSection.innerHTML = '<p class="error-text">Failed to load comments.</p>';
    }
}

async function handleNewComment(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const postId = form.dataset.postId;
    const content = form.querySelector('textarea').value;
    const token = getAuthToken();

    if (!token) return showNotification("You must be logged in to comment.", false);

    try {
        const response = await fetch(`${API_BASE}/posts/${postId}/comment`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ content })
        });

        if (response.ok) {
            form.reset();
            
            const postDiv = form.closest('.post');
            const commentCountSpan = postDiv.querySelector('.comment-count');
            commentCountSpan.textContent = parseInt(commentCountSpan.textContent) + 1;

            const commentBtn = postDiv.querySelector('.comment-btn');
            const commentsSection = postDiv.querySelector('.comments-section');
            commentsSection.style.display = 'none'; 
            toggleComments({ currentTarget: commentBtn });
            
            showNotification("Comment posted! 💬", true);
            
        } else {
            showNotification("Failed to add comment. Session expired?", false);
        }
    } catch (error) {
        console.error('Error adding comment:', error);
        showNotification("Network error adding comment.", false);
    }
}
//Notification Bar
function showNotification(message, isSuccess = true) {
    const bar = document.getElementById('notification-bar');
    if (!bar) return alert(message); // Fallback

    bar.textContent = message;
    bar.style.backgroundColor = isSuccess ? 'var(--primary-color)' : '#dc3545'; // Green/Red
    bar.style.display = 'block';

    setTimeout(() => {
        bar.style.display = 'none';
    }, 3000);
}

// --- 5. Initialization ---

// Run this when the page loads
document.addEventListener('DOMContentLoaded', updateUI);