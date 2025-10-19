// public/js/profile.js

const API_BASE = 'http://localhost:3000/api';

// --- Utility Functions (Provided) ---

function getTargetUserId() {
    const params = new URLSearchParams(window.location.search);
    return params.get('id');
}

function getAuthToken() {
    return localStorage.getItem('token');
}

function getCurrentUserId() {
    return localStorage.getItem('userId');
}

function formatTime(timestamp) {
    const now = new Date();
    const then = new Date(timestamp);
    const diff = now - then;
    const minutes = Math.floor(diff / (1000 * 60));
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
    return then.toLocaleDateString();
}

// --- Global State & Elements ---

const targetUserId = getTargetUserId();
const currentUserId = getCurrentUserId();
const postsContainer = document.getElementById('user-posts-container');
const followBtn = document.getElementById('follow-btn');
const logoutBtn = document.getElementById('logout-btn');
let isFollowing = false;

// --- 1. Post Rendering Function (Required for fetchUserPosts) ---
function renderPost(post) {
    const postDiv = document.createElement('div');
    postDiv.className = 'post';
    
    // Simplified rendering for the profile page
    postDiv.innerHTML = `
        <div class="post-header">
            <span class="post-user">${post.username}</span>
            <span class="post-timestamp">${formatTime(post.created_at)}</span>
        </div>
        <p class="post-content">${post.content}</p>
        <div class="post-actions">
            <span style="font-size: 0.9em; color: var(--secondary-color);">
                ❤️ ${post.like_count} Likes
            </span>
        </div>
    `;
    postsContainer.appendChild(postDiv);
}

// --- 2. Fetch User Posts (The missing link) ---
async function fetchUserPosts() {
    if (!targetUserId) return; // Should already be handled by fetchProfile

    try {
        // Fetch posts from the dedicated backend endpoint: GET /api/posts/user/:userId
        const response = await fetch(`${API_BASE}/posts/user/${targetUserId}`); 
        
        if (!response.ok) {
            throw new Error('Failed to fetch user posts from the server.');
        }

        const userPosts = await response.json();

        postsContainer.innerHTML = ''; // Clear "Loading posts..."
        
        if (userPosts.length === 0) {
            postsContainer.innerHTML = '<p>This user has no posts yet.</p>';
            return;
        }

        userPosts.forEach(renderPost);

    } catch (error) {
        console.error('Error fetching user posts:', error);
        // Display error in the post section
        postsContainer.innerHTML = '<p class="error-text">Failed to load posts or server error.</p>';
    }
}


// --- 3. Fetch Profile Data (Your updated function) ---
async function fetchProfile() {
    if (!targetUserId) {
        document.getElementById('profile-card').innerHTML = '<p class="error-text">User ID not specified.</p>';
        return;
    }

    try {
        // Step 1: Fetch main profile stats
        const response = await fetch(`${API_BASE}/profile/${targetUserId}`);
        
        if (!response.ok) {
            if (response.status === 404) {
                 document.getElementById('profile-card').innerHTML = '<p class="error-text">User profile not found.</p>';
                 return;
            }
            // Throwing the error here directs flow to the catch block
            throw new Error(`HTTP error! Status: ${response.status}`);
        }
        
        const user = await response.json();

        // Step 2: Update DOM elements with profile data
        document.getElementById('profile-title').textContent = `${user.username}'s Profile`;
        document.getElementById('profile-username').textContent = user.username;
        document.getElementById('profile-bio').textContent = user.bio || 'No bio yet.';
        document.getElementById('stat-posts').textContent = `${user.postCount} Posts`;
        document.getElementById('stat-followers').textContent = `${user.followerCount} Followers`;
        document.getElementById('stat-following').textContent = `${user.followingCount} Following`;
        document.getElementById('posts-username').textContent = user.username;

        // Step 3: Check follow status for the follow button
        setupFollowButton(); // Call setup function instead of checkFollowStatus directly
        
        // 🚨 CRITICAL: Call the function to load the user's posts
        fetchUserPosts(); 

    } catch (error) {
        // Catch-all error for the profile section
        console.error('Error fetching profile or profile stats:', error);
        document.getElementById('profile-card').innerHTML = '<p class="error-text">Failed to load profile data. Check Network Tab (F12).</p>';
    }
}


// --- 4. Follow Status & Toggle (Simplified for readability) ---

async function handleFollowToggle() {
    const token = getAuthToken();
    if (!token) return alert("You must be logged in to follow users.");
    
    try {
        const response = await fetch(`${API_BASE}/users/${targetUserId}/follow`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) {
            alert("Failed to change follow status. Session expired or server error.");
            return;
        }

        const data = await response.json();
        isFollowing = data.following; 

        // Update button text and class
        followBtn.textContent = isFollowing ? 'Unfollow' : 'Follow';
        followBtn.classList.toggle('followed', isFollowing);
        
        // Refresh profile to update follower count instantly
        fetchProfile();

    } catch (error) {
        console.error('Error handling follow:', error);
        alert("Network error handling follow.");
    }
}

function setupFollowButton() {
    if (!currentUserId || currentUserId == targetUserId) {
        followBtn.style.display = 'none';
        return;
    }

    followBtn.style.display = 'block';
    followBtn.textContent = isFollowing ? 'Unfollow' : 'Follow'; // Initialize text
    followBtn.classList.toggle('followed', isFollowing);
    
    // Add event listener only once
    if (!followBtn.dataset.listenerAdded) {
        followBtn.addEventListener('click', handleFollowToggle);
        followBtn.dataset.listenerAdded = 'true';
    }
}


// --- 5. Initialization ---

document.addEventListener('DOMContentLoaded', () => {
    // Setup logout button functionality
    if (currentUserId) {
        document.getElementById('logout-btn')?.style.display == 'inline-block';
        document.getElementById('logout-btn')?.addEventListener('click', () => {
            localStorage.removeItem('token');
            localStorage.removeItem('userId');
            window.location.href = '/'; 
        });
    }

    fetchProfile();
});
// --- 6. Bio Editing Functionality (Bonus) ---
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

