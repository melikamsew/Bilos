// Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyDcXzh-Fa-6qkSc4vnpzMppR0fR-qZMR5g",
    authDomain: "cctv-report.firebaseapp.com",
    projectId: "cctv-report",
    storageBucket: "cctv-report.firebasestorage.app",
    messagingSenderId: "828222003965",
    appId: "1:828222003965:web:1a11f1d3a5a4913da17c94",
    measurementId: "G-GT4P1P08VS"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

// Global variables
let allConsolidatedStatus = {};
let allReports = [];
let allBranches = new Set();
let allSenders = new Set();
let currentUser = null;

// DOM elements
let branchFilter, statusFilter, shiftFilter, senderFilter, startDateFilter, endDateFilter;
let applyFiltersBtn, clearFiltersBtn;
let onlineCountSpan, offlineCountSpan, reportsCountSpan, branchesCountSpan, incidentsCountSpan;
let modal, modalTitle, cameraList, closeBtn;

// Initialize the application when DOM is loaded
document.addEventListener('DOMContentLoaded', function() {
    initializeElements();
    checkAuthentication();
    setupEventListeners();
    setDefaultDateRange();
    loadReports();
    
    // Service Worker Registration
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('service-worker.js')
            .then(function(registration) {
                console.log('ServiceWorker registration successful with scope: ', registration.scope);
            })
            .catch(function(error) {
                console.log('ServiceWorker registration failed: ', error);
            });
    }
});

function initializeElements() {
    branchFilter = document.getElementById('branch-filter');
    statusFilter = document.getElementById('status-filter');
    shiftFilter = document.getElementById('shift-filter');
    senderFilter = document.getElementById('sender-filter');
    startDateFilter = document.getElementById('start-date');
    endDateFilter = document.getElementById('end-date');
    applyFiltersBtn = document.getElementById('apply-filters');
    clearFiltersBtn = document.getElementById('clear-filters');
    onlineCountSpan = document.getElementById('online-value');
    offlineCountSpan = document.getElementById('offline-value');
    reportsCountSpan = document.getElementById('reports-value');
    branchesCountSpan = document.getElementById('branches-value');
    incidentsCountSpan = document.getElementById('incidents-value');
    modal = document.getElementById('cameraModal');
    modalTitle = document.getElementById('modal-title');
    cameraList = document.getElementById('camera-list');
    closeBtn = document.querySelector('.close-btn');
}

async function checkAuthentication() {
    // Check Firebase auth state
    auth.onAuthStateChanged(async (user) => {
        if (user) {
            // User is signed in
            currentUser = user;
            await initializeUserSession(user);
        } else {
            // No user signed in, check localStorage fallback
            if (localStorage.getItem('cctv_display_loggedIn') !== 'true') {
                window.location.href = 'displaylogin.html';
                return;
            }
            await initializeLocalUser();
        }
    });
}

async function initializeUserSession(user) {
    try {
        // Get user data from Firestore
        const userDoc = await db.collection('users').doc(user.uid).get();
        if (userDoc.exists) {
            const userData = userDoc.data();
            
            // Store user info
            localStorage.setItem('cctv_display_loggedIn', 'true');
            localStorage.setItem('cctv_display_username', userData.displayName || user.email);
            localStorage.setItem('cctv_display_userrole', userData.role || 'viewer');
            localStorage.setItem('cctv_display_userid', user.uid);
            
            // Track page access
            trackUserAction('PAGE_ACCESS', userData.displayName || user.email, { 
                page: 'display.html', 
                role: userData.role,
                userId: user.uid
            });
            
            // Show admin panel button only for admins
            if (userData.role === 'admin') {
                document.getElementById('admin-panel-btn').style.display = 'block';
                document.getElementById('admin-panel-btn').onclick = function() {
                    window.location.href = 'admin-panel.html';
                };
            }
        }
    } catch (error) {
        console.error('Error initializing user session:', error);
        window.location.href = 'displaylogin.html';
    }
}

async function initializeLocalUser() {
    const username = localStorage.getItem('cctv_display_username');
    const role = localStorage.getItem('cctv_display_userrole');
    
    if (username) {
        trackUserAction('PAGE_ACCESS', username, { 
            page: 'display.html', 
            role: role,
            authType: 'local'
        });
        
        // Show admin panel button only for admins
        if (role === 'admin') {
            document.getElementById('admin-panel-btn').style.display = 'block';
            document.getElementById('admin-panel-btn').onclick = function() {
                window.location.href = 'admin-panel.html';
            };
        }
    }
}

function setupEventListeners() {
    // Period buttons
    document.querySelectorAll('button[data-period]').forEach(btn => {
        btn.onclick = function() {
            document.querySelectorAll('button[data-period]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const period = btn.getAttribute('data-period');
            document.getElementById('summary-table').style.display = 'none';
            renderReports(period);
        }
    });

    // Filter buttons
    applyFiltersBtn.onclick = function() {
        const period = document.querySelector('button.active').getAttribute('data-period');
        document.getElementById('summary-table').style.display = 'none';
        renderReports(period);
    };

    clearFiltersBtn.onclick = function() {
        branchFilter.value = "";
        statusFilter.value = "";
        shiftFilter.value = "";
        senderFilter.value = "";
        setDefaultDateRange();
        
        const period = document.querySelector('button.active').getAttribute('data-period');
        document.getElementById('summary-table').style.display = 'none';
        renderReports(period);
    };

    // Action buttons
    document.getElementById('auto-summary-btn').onclick = function() {
        const period = document.querySelector('button.active').getAttribute('data-period') || 'all';
        document.getElementById('summary-table').innerHTML = renderSummary(period);
        document.getElementById('summary-table').style.display = 'block';
        document.getElementById('reports-list').innerHTML = '';
    };

    document.getElementById('export-pdf-btn').onclick = exportToPDF;

    // Logout functionality
    document.getElementById('logout-btn').addEventListener('click', async function() {
        const username = localStorage.getItem('cctv_display_username');
        const userId = localStorage.getItem('cctv_display_userid');
        
        trackUserAction('LOGOUT', username, { 
            page: 'display.html',
            userId: userId
        });
        
        // Sign out from Firebase
        try {
            await auth.signOut();
        } catch (error) {
            console.log('Firebase signout error:', error);
        }
        
        // Clear local storage
        localStorage.removeItem('cctv_display_loggedIn');
        localStorage.removeItem('cctv_display_username');
        localStorage.removeItem('cctv_display_userrole');
        localStorage.removeItem('cctv_display_userid');
        
        window.location.href = 'displaylogin.html';
    });

    // Modal functionality
    closeBtn.onclick = function() { modal.style.display = "none"; }
    window.onclick = function(event) {
        if (event.target === modal) {
            modal.style.display = "none";
        }
    }

    // Summary count click handlers
    document.querySelector('.online-count').onclick = () => showCameraDetails('Online');
    document.querySelector('.offline-count').onclick = () => showCameraDetails('Offline');
    document.querySelector('.reports-count').onclick = showReportsSummary;
    document.querySelector('.branches-count').onclick = showBranchesSummary;
    document.querySelector('.incidents-count').onclick = showIncidentsSummary;
}

function setDefaultDateRange() {
    const today = new Date();
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(today.getDate() - 7);
    
    startDateFilter.value = oneWeekAgo.toISOString().split('T')[0];
    endDateFilter.value = today.toISOString().split('T')[0];
}

// Core functionality functions
async function getReports() {
    try {
        const snapshot = await db.collection("reports")
            .orderBy("createdAt", "desc")
            .get();
        
        return snapshot.docs.map(doc => {
            const data = doc.data();
            
            if (!data.data || !Array.isArray(data.data)) {
                console.warn(`Report ${doc.id} has unexpected structure`);
                data.data = [];
            }
            
            return {
                id: doc.id,
                ...data,
                timestamp: data.createdAt ? data.createdAt.toDate().toISOString() : new Date().toISOString()
            };
        });
    } catch (e) {
        console.error("Failed to get reports from Firestore:", e);
        return [];
    }
}

function populateFilterSelectors(reports) {
    const branches = new Set();
    const senders = new Set();
    
    reports.forEach(report => {
        report.data.forEach(branch => {
            branches.add(branch.branch);
            allBranches.add(branch.branch);
        });
        if (report.sender) {
            senders.add(report.sender);
            allSenders.add(report.sender);
        }
    });

    // Populate branch filter
    branchFilter.innerHTML = '<option value="">All Branches</option>';
    branches.forEach(branch => {
        const option = document.createElement('option');
        option.value = branch;
        option.textContent = branch;
        branchFilter.appendChild(option);
    });

    // Populate sender filter
    senderFilter.innerHTML = '<option value="">All Senders</option>';
    senders.forEach(sender => {
        const option = document.createElement('option');
        option.value = sender;
        option.textContent = sender;
        senderFilter.appendChild(option);
    });
}

function formatDate(dateString) {
    const date = new Date(dateString);
    const options = { year: 'numeric', month: 'long', day: 'numeric' };
    return date.toLocaleDateString('en-US', options);
}

function capitalize(str) { 
    return str.charAt(0).toUpperCase() + str.slice(1); 
}

function isCameraOffline(status) {
    if (!status) return false;
    
    const offlineKeywords = ['offline', 'camera offline', 'not working'];
    const statusLower = status.toLowerCase().trim();
    
    return offlineKeywords.some(keyword => statusLower.includes(keyword));
}

function getFilteredReports(period, branch, status, shift, sender, startDate, endDate) {
    return allReports.map(r => {
        // Filter the data within each report
        const filteredData = r.data.filter(branchData => {
            let branchStatusMatch = true;
            
            if (status) {
                if (status === "Online") {
                    // Branch is considered "Online" if ALL cameras are Online
                    branchStatusMatch = branchData.cameras.every(cam => !isCameraOffline(cam.problem));
                } else if (status === "Offline") {
                    // Branch is considered "Offline" if ANY camera is offline
                    branchStatusMatch = branchData.cameras.some(cam => isCameraOffline(cam.problem));
                }
            }
            
            // Check branch name filter
            const branchNameMatch = !branch || branchData.branch === branch;
            
            return branchStatusMatch && branchNameMatch;
        });
        
        // Return a copy of the report with filtered data
        return {
            ...r,
            data: filteredData
        };
    }).filter(r => {
        // Filter out reports that have no data after branch filtering
        const hasData = r.data.length > 0;
        
        // Period filter
        const isPeriodMatch = period === 'all' ? true : r.period === period;
        
        // Shift filter
        const isShiftMatch = !shift || r.shift === shift;
        
        // Sender filter
        const isSenderMatch = !sender || r.sender === sender;
        
        // Date filter
        let isDateMatch = true;
        if (startDate || endDate) {
            const reportDate = new Date(r.timestamp);
            const start = startDate ? new Date(startDate) : null;
            const end = endDate ? new Date(endDate + 'T23:59:59') : null;
            
            if (start && reportDate < start) isDateMatch = false;
            if (end && reportDate > end) isDateMatch = false;
        }
        
        return hasData && isPeriodMatch && isShiftMatch && isSenderMatch && isDateMatch;
    });
}

function calculateConsolidatedStatus(reports, branch) {
    const consolidatedStatus = {};
    
    if (reports.length === 0) return consolidatedStatus;
    
    // Process reports from OLDEST to NEWEST
    const sortedReports = [...reports].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    
    sortedReports.forEach(rep => {
        rep.data.forEach(branchData => {
            const branchName = branchData.branch;
            if (branch && branchName !== branch) return;
            
            // Initialize branch if not exists
            if (!consolidatedStatus[branchName]) {
                consolidatedStatus[branchName] = {
                    total_cameras: branchData.total_cameras,
                    cameras: {}
                };
            }
            
            // Update camera statuses - LATEST REPORT WINS
            branchData.cameras.forEach(cam => {
                if (cam.name === 'All Cameras' || cam.name === 'all-cameras') {
                    // Update ALL cameras with current status
                    for (let i = 1; i <= consolidatedStatus[branchName].total_cameras; i++) {
                        consolidatedStatus[branchName].cameras[`Camera ${i}`] = cam.problem;
                    }
                } else {
                    // Update individual camera
                    let cameraName = cam.name;
                    
                    // Handle different camera naming formats
                    if (!consolidatedStatus[branchName].cameras[cameraName]) {
                        const cameraMatch = cam.name.match(/(\d+)/);
                        if (cameraMatch) {
                            cameraName = `Camera ${cameraMatch[1]}`;
                        }
                    }
                    
                    consolidatedStatus[branchName].cameras[cameraName] = cam.problem;
                }
            });
        });
    });
    
    // Initialize any missing cameras as "Online" (default assumption)
    for (const branchName in consolidatedStatus) {
        for (let i = 1; i <= consolidatedStatus[branchName].total_cameras; i++) {
            const cameraName = `Camera ${i}`;
            if (!consolidatedStatus[branchName].cameras[cameraName]) {
                consolidatedStatus[branchName].cameras[cameraName] = "Online";
            }
        }
    }
    
    return consolidatedStatus;
}

function updateSummaryCounts(reports, consolidatedStatus) {
    let totalOnline = 0;
    let totalOffline = 0;
    let totalReports = reports.length;
    let totalBranches = allBranches.size;
    let totalIncidents = 0;

    // Calculate online/offline counts and incidents
    for (const branchName in consolidatedStatus) {
        const statusList = Object.values(consolidatedStatus[branchName].cameras);
        const offlineCount = statusList.filter(s => isCameraOffline(s)).length;
        totalOffline += offlineCount;
        totalOnline += statusList.length - offlineCount;
    }

    // Count incidents
    reports.forEach(report => {
        report.data.forEach(branchData => {
            if (branchData.incidents && branchData.incidents.length > 0) {
                totalIncidents += branchData.incidents.length;
            }
        });
    });

    // Update the UI
    onlineCountSpan.textContent = totalOnline;
    offlineCountSpan.textContent = totalOffline;
    reportsCountSpan.textContent = totalReports;
    branchesCountSpan.textContent = totalBranches;
    incidentsCountSpan.textContent = totalIncidents;
}

function renderSummary(period) {
    const branch = document.getElementById('branch-filter').value;
    const status = document.getElementById('status-filter').value;
    const shift = document.getElementById('shift-filter').value;
    const sender = document.getElementById('sender-filter').value;
    const startDate = document.getElementById('start-date').value;
    const endDate = document.getElementById('end-date').value;
    
    const reports = getFilteredReports(period, branch, status, shift, sender, startDate, endDate);
    allConsolidatedStatus = calculateConsolidatedStatus(reports, branch);
    
    // Update the summary counts
    updateSummaryCounts(reports, allConsolidatedStatus);

    let summary = {};

    for (const branchName in allConsolidatedStatus) {
        const statusList = Object.values(allConsolidatedStatus[branchName].cameras);
        const offlineCount = statusList.filter(s => isCameraOffline(s)).length;
        
        let problemCounts = {};
        statusList.filter(s => isCameraOffline(s)).forEach(problem => {
            problemCounts[problem] = (problemCounts[problem] || 0) + 1;
        });

        const totalCams = allConsolidatedStatus[branchName].total_cameras;
        const onlineCount = totalCams - offlineCount;

        summary[branchName] = {
            total: totalCams,
            online: onlineCount,
            offline: offlineCount,
            problems: problemCounts
        };
    }

    let html = '';
    if (Object.keys(summary).length === 0) {
        html = '<em>No reports found for summary.</em>';
    } else {
        html = `<table>
            <thead>
                <tr>
                    <th>Branch</th>
                    <th>Total Cameras</th>
                    <th>Online</th>
                    <th>Offline</th>
                    <th>Breakdown</th>
                </tr>
            </thead>
            <tbody>`;
        for (const [branchName, stat] of Object.entries(summary)) {
            let breakdownHtml = Object.entries(stat.problems).map(([problem, count]) => `${problem}: ${count}`).join(', ');
            if (breakdownHtml === '') breakdownHtml = 'None';
            html += `<tr>
                <td>${branchName}</td>
                <td><b>${stat.total}</b></td>
                <td style="color:${stat.online > 0 ? '#28a745' : '#888'}">${stat.online}</td>
                <td style="color:${stat.offline > 0 ? '#dc3545' : '#888'}">${stat.offline}</td>
                <td>${breakdownHtml}</td>
            </tr>`;
        }
        html += '</tbody></table>';
    }
    return html;
}

function renderReports(period) {
    const branch = document.getElementById('branch-filter').value;
    const status = document.getElementById('status-filter').value;
    const shift = document.getElementById('shift-filter').value;
    const sender = document.getElementById('sender-filter').value;
    const startDate = document.getElementById('start-date').value;
    const endDate = document.getElementById('end-date').value;
    
    const reports = getFilteredReports(period, branch, status, shift, sender, startDate, endDate);
    const listDiv = document.getElementById('reports-list');
    listDiv.innerHTML = '';
    
    if (reports.length === 0) {
        listDiv.innerHTML = `
            <div class="report-block">
                <em>No reports found matching this.</em>
            </div>
        `;
        return;
    }
    
    allConsolidatedStatus = calculateConsolidatedStatus(reports, branch);
    updateSummaryCounts(reports, allConsolidatedStatus);
    
    reports.forEach((r) => {
        const date = new Date(r.timestamp);
        let html = `<div class="report-block">
            <div class="report-header">
                <h2>${capitalize(r.period)} Report</h2>
                <div class="report-meta">
                    <div class="report-meta-item">
                        <span class="label">Date:</span>
                        <span class="date-value">${formatDate(r.timestamp)}</span>
                    </div>
                    <div class="report-meta-item">
                        <span class="label">Shift:</span>
                        <span class="shift-value">${r.shift}</span>
                    </div>
                    <div class="report-meta-item">
                        <span class="label">Sender:</span>
                        <span class="sender-value">${r.sender}</span>
                    </div>
                </div>
            </div>`;
        
        // Only show delete buttons for admins
        const userRole = localStorage.getItem('cctv_display_userrole');
        if (userRole === 'admin') {
            html += `<div class="report-actions">
                <button class="delete-btn" onclick="deleteReport('${r.id}')">Delete Report</button>
            </div>`;
        }
        
        r.data.forEach(branchData => {
            if (branch && branchData.branch !== branch) { return; }
            
            let filteredCameras = branchData.cameras;
            if (status === "Online") {
                filteredCameras = branchData.cameras.filter(cam => !isCameraOffline(cam.problem));
            } else if (status === "Offline") {
                filteredCameras = branchData.cameras.filter(cam => isCameraOffline(cam.problem));
            }
            
            html += `<div class="branch-section">
                <div class="branch-header">
                    <h3>${branchData.branch}</h3>
                    <p><b>Total Cameras:</b> ${branchData.total_cameras}</p>
                </div>`;
                
            if (filteredCameras.length > 0) {
                html += `<div class="table-container branch-table">
                    <table class="cam-table">
                        <thead>
                            <tr>
                                <th>Camera</th>
                                <th>Status</th>
                                <th>Date/Time</th>
                                <th>Remark</th>`;
                
                // Only show action column for admins
                if (userRole === 'admin') {
                    html += `<th class="action-column">Action</th>`;
                }
                
                html += `</tr>
                        </thead>
                        <tbody>
                        ${filteredCameras.map(cam => {
                            let color = isCameraOffline(cam.problem) ? "#dc3545" : "#28a745";
                            let row = `<tr>
                                <td>${cam.name}</td>
                                <td style="color:${color}">${cam.problem}</td>
                                <td>${cam.problem_time ? new Date(cam.problem_time).toLocaleString() : ""}</td>
                                <td>${cam.remark || ""}</td>`;
                            
                            // Only show delete button for admins
                            if (userRole === 'admin') {
                                row += `<td class="action-column"><button class="delete-btn" onclick="event.stopPropagation(); deleteCamera('${r.id}', '${branchData.branch}', '${cam.name}')">Delete</button></td>`;
                            }
                            
                            row += `</tr>`;
                            return row;
                        }).join('')}
                        </tbody>
                    </table>
                </div>`;
            }
            
            if (branchData.incidents && branchData.incidents.length > 0) {
                html += `<div class="incident-toggle" onclick="toggleIncidents(this)">
                    <span>Incidents (${branchData.incidents.length})</span>
                    <span>+</span>
                </div>
                <div class="incident-content" style="display:none;">
                    <div class="table-container">
                        <table class="incident-table">
                            <thead>
                                <tr>
                                    <th>Type</th>
                                    <th>Details</th>
                                    <th>Camera</th>
                                    <th>Time</th>
                                    <th>Description</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${branchData.incidents.map(incident => `
                                    <tr>
                                        <td>${incident.type}</td>
                                        <td>${incident.details}</td>
                                        <td>${incident.camera || 'N/A'}</td>
                                        <td>${incident.time ? new Date(incident.time).toLocaleString() : 'N/A'}</td>
                                        <td>${incident.description}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>`;
            }
            
            html += `</div>`;
        });
        html += `</div>`;
        listDiv.innerHTML += html;
    });
}

async function deleteReport(reportId) {
    if (!confirm("Are you sure you want to delete this report? This action cannot be undone.")) {
        return;
    }
    
    try {
        const username = localStorage.getItem('cctv_display_username');
        const userId = localStorage.getItem('cctv_display_userid');
        
        trackUserAction('REPORT_DELETED', username, { 
            reportId: reportId,
            userId: userId
        });
        
        await db.collection("reports").doc(reportId).delete();
        alert("Report deleted successfully!");
        await loadDataAndRender();
    } catch (error) {
        console.error("Error deleting report:", error);
        alert("Error deleting report. Please try again.");
    }
}

async function deleteCamera(reportId, branchName, cameraName) {
    if (!confirm(`Are you sure you want to delete camera "${cameraName}" from branch "${branchName}"?`)) {
        return;
    }
    
    try {
        const username = localStorage.getItem('cctv_display_username');
        const userId = localStorage.getItem('cctv_display_userid');
        
        trackUserAction('CAMERA_DELETED', username, { 
            reportId: reportId, 
            branch: branchName, 
            camera: cameraName,
            userId: userId
        });
        
        const reportRef = db.collection("reports").doc(reportId);
        const reportDoc = await reportRef.get();
        
        if (!reportDoc.exists) {
            alert("Report not found!");
            return;
        }
        
        const reportData = reportDoc.data();
        const updatedData = reportData.data.map(branchData => {
            if (branchData.branch === branchName) {
                // Filter out the camera to delete
                branchData.cameras = branchData.cameras.filter(cam => cam.name !== cameraName);
            }
            return branchData;
        });
        
        await reportRef.update({ data: updatedData });
        alert("Camera deleted successfully!");
        await loadDataAndRender();
    } catch (error) {
        console.error("Error deleting camera:", error);
        alert("Error deleting camera. Please try again.");
    }
}

function toggleIncidents(element) {
    const content = element.nextElementSibling;
    const icon = element.querySelector('span:last-child');
    
    if (content.style.display === 'block') {
        content.style.display = 'none';
        icon.textContent = '+';
    } else {
        content.style.display = 'block';
        icon.textContent = '-';
    }
}

function showCameraDetails(status) {
    let cameraListHtml = "";
    let foundCameras = [];
    
    for (const branchName in allConsolidatedStatus) {
        for (const camName in allConsolidatedStatus[branchName].cameras) {
            const cameraStatus = allConsolidatedStatus[branchName].cameras[camName];
            const isOffline = isCameraOffline(cameraStatus);
            
            if (status === 'Online' && !isOffline) {
                foundCameras.push({ branch: branchName, name: camName });
            } else if (status !== 'Online' && isOffline) {
                foundCameras.push({ branch: branchName, name: camName, problem: cameraStatus });
            }
        }
    }

    if (foundCameras.length === 0) {
        cameraListHtml = `<li>No cameras found.</li>`;
    } else {
        foundCameras.forEach(cam => {
            cameraListHtml += `<li><b>${cam.name}</b> in <b>${cam.branch}</b>`;
            if (cam.problem) {
                cameraListHtml += ` (Status: ${cam.problem})`;
            }
            cameraListHtml += `</li>`;
        });
    }

    modalTitle.textContent = `${status} Cameras`;
    cameraList.innerHTML = cameraListHtml;
    modal.style.display = "flex";
}

function showReportsSummary() {
    modalTitle.textContent = "All Reports Summary";
    let reportListHtml = "";
    
    if (allReports.length === 0) {
        reportListHtml = `<li>No reports found.</li>`;
    } else {
        allReports.forEach(report => {
            const date = new Date(report.timestamp);
            reportListHtml += `<li>
                <b>${capitalize(report.period)} Report</b> - 
                ${date.toLocaleDateString()} - 
                ${report.shift} Shift - 
                ${report.sender}
            </li>`;
        });
    }
    
    cameraList.innerHTML = reportListHtml;
    modal.style.display = "flex";
}

function showBranchesSummary() {
    modalTitle.textContent = "All Branches";
    let branchListHtml = "";
    
    if (allBranches.size === 0) {
        branchListHtml = `<li>No branches found.</li>`;
    } else {
        allBranches.forEach(branch => {
            branchListHtml += `<li>${branch}</li>`;
        });
    }
    
    cameraList.innerHTML = branchListHtml;
    modal.style.display = "flex";
}

function showIncidentsSummary() {
    modalTitle.textContent = "All Incidents";
    let incidentListHtml = "";
    let foundIncidents = [];
    
    allReports.forEach(report => {
        report.data.forEach(branchData => {
            if (branchData.incidents && branchData.incidents.length > 0) {
                branchData.incidents.forEach(incident => {
                    foundIncidents.push({
                        type: incident.type,
                        details: incident.details,
                        camera: incident.camera || 'N/A',
                        time: incident.time ? new Date(incident.time).toLocaleString() : 'N/A',
                        description: incident.description,
                        branch: branchData.branch,
                        reportDate: new Date(report.timestamp).toLocaleDateString()
                    });
                });
            }
        });
    });

    if (foundIncidents.length === 0) {
        incidentListHtml = `<li>No incidents found.</li>`;
    } else {
        foundIncidents.forEach(incident => {
            incidentListHtml += `<li>
                <b>${incident.type}</b> in <b>${incident.branch}</b><br>
                <small>Camera: ${incident.camera} | Time: ${incident.time}</small><br>
                <small>Details: ${incident.details}</small>
            </li>`;
        });
    }
    
    cameraList.innerHTML = incidentListHtml;
    modal.style.display = "flex";
}

// Define the function first
async function exportToPDF() {
    const exportBtn = document.getElementById('export-pdf-btn');
    const originalText = exportBtn.innerHTML;
    exportBtn.innerHTML = '<span class="loading"></span> Exporting...';
    exportBtn.disabled = true;
    
    try {
        const username = localStorage.getItem('cctv_display_username');
        const userId = localStorage.getItem('cctv_display_userid');
        
        // Check if tracking function exists before calling it
        if (typeof trackUserAction === 'function') {
            trackUserAction('PDF_EXPORT', username, { 
                timestamp: new Date().toISOString(),
                userId: userId
            });
        }
        
        // Check if jsPDF is available
        if (typeof window.jspdf === 'undefined') {
            throw new Error('PDF library not loaded');
        }
        
        window.jsPDF = window.jspdf.jsPDF;
        const doc = new jsPDF('p', 'pt', 'a4');
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        
        let yPosition = 50;
        
        // Add title with styling
        doc.setFontSize(20);
        doc.setTextColor(255, 165, 0); // Orange
        doc.setFont(undefined, 'bold');
        doc.text("Bilo'S CCTV Reports", pageWidth / 2, yPosition, { align: "center" });
        yPosition += 40;
        
        // Get current filtered reports
        const activePeriodBtn = document.querySelector('button.active');
        if (!activePeriodBtn) {
            throw new Error('No active period button found');
        }
        
        const period = activePeriodBtn.getAttribute('data-period');
        const branch = document.getElementById('branch-filter').value;
        const status = document.getElementById('status-filter').value;
        const shift = document.getElementById('shift-filter').value;
        const sender = document.getElementById('sender-filter').value;
        const startDate = document.getElementById('start-date').value;
        const endDate = document.getElementById('end-date').value;
        
        // Check if getFilteredReports function exists
        if (typeof getFilteredReports !== 'function') {
            throw new Error('getFilteredReports function not found');
        }
        
        const reports = getFilteredReports(period, branch, status, shift, sender, startDate, endDate);
        
        if (!reports || reports.length === 0) {
            doc.setFontSize(14);
            doc.setTextColor(100, 100, 100);
            doc.text("No reports found.", pageWidth / 2, yPosition, { align: "center" });
        } else {
            // Check if we're showing summary table or reports
            const summaryTable = document.getElementById('summary-table');
            const isSummaryView = summaryTable && summaryTable.style.display !== 'none';
            
            if (isSummaryView) {
                // Check if calculateConsolidatedStatus function exists
                if (typeof calculateConsolidatedStatus !== 'function') {
                    throw new Error('calculateConsolidatedStatus function not found');
                }
                
                // Export summary table data
                const consolidatedStatus = calculateConsolidatedStatus(reports, branch);
                
                if (Object.keys(consolidatedStatus).length > 0) {
                    // Summary table header with equal column spacing
                    doc.setFillColor(248, 249, 250);
                    doc.rect(40, yPosition - 8, pageWidth - 80, 15, 'F');
                    
                    doc.setFontSize(12);
                    doc.setTextColor(0, 0, 0);
                    doc.setFont(undefined, 'bold');
                    
                    // Equal column spacing
                    const colWidth = (pageWidth - 100) / 5; // 5 columns with equal width
                    doc.text("Branch", 50, yPosition);
                    doc.text("Total", 50 + colWidth, yPosition);
                    doc.text("Online", 50 + (colWidth * 2), yPosition);
                    doc.text("Offline", 50 + (colWidth * 3), yPosition);
                    doc.text("Breakdown", 50 + (colWidth * 4), yPosition);
                    yPosition += 20;
                    
                    doc.setFont(undefined, 'normal');
                    doc.setFontSize(10);
                    
                    // Summary table rows
                    for (const branchName in consolidatedStatus) {
                        if (yPosition > pageHeight - 30) {
                            doc.addPage();
                            yPosition = 50;
                            // Re-add table header on new page
                            doc.setFillColor(248, 249, 250);
                            doc.rect(40, yPosition - 8, pageWidth - 80, 15, 'F');
                            doc.setFont(undefined, 'bold');
                            doc.setFontSize(12);
                            doc.text("Branch", 50, yPosition);
                            doc.text("Total", 50 + colWidth, yPosition);
                            doc.text("Online", 50 + (colWidth * 2), yPosition);
                            doc.text("Offline", 50 + (colWidth * 3), yPosition);
                            doc.text("Breakdown", 50 + (colWidth * 4), yPosition);
                            yPosition += 20;
                            doc.setFont(undefined, 'normal');
                            doc.setFontSize(10);
                        }
                        
                        const statusList = Object.values(consolidatedStatus[branchName].cameras);
                        const offlineCount = statusList.filter(s => isCameraOffline(s)).length;
                        const onlineCount = statusList.length - offlineCount;
                        
                        let problemCounts = {};
                        statusList.filter(s => isCameraOffline(s)).forEach(problem => {
                            problemCounts[problem] = (problemCounts[problem] || 0) + 1;
                        });
                        
                        let breakdownHtml = Object.entries(problemCounts).map(([problem, count]) => `${problem}: ${count}`).join(', ');
                        if (breakdownHtml === '') breakdownHtml = 'None';
                        
                        // Branch row
                        doc.text(branchName, 50, yPosition);
                        doc.text(consolidatedStatus[branchName].total_cameras.toString(), 50 + colWidth, yPosition);
                        
                        // Online count in green
                        doc.setTextColor(40, 167, 69);
                        doc.text(onlineCount.toString(), 50 + (colWidth * 2), yPosition);
                        
                        // Offline count in red
                        doc.setTextColor(220, 53, 69);
                        doc.text(offlineCount.toString(), 50 + (colWidth * 3), yPosition);
                        
                        // Breakdown - handle long text with auto-widening
                        doc.setTextColor(0, 0, 0);
                        const maxBreakdownWidth = colWidth - 20; // Slightly less than column width
                        const breakdownLines = doc.splitTextToSize(breakdownHtml, maxBreakdownWidth);
                        
                        for (let i = 0; i < breakdownLines.length; i++) {
                            doc.text(breakdownLines[i], 50 + (colWidth * 4), yPosition + (i * 12));
                        }
                        yPosition += Math.max(20, breakdownLines.length * 12);
                    }
                }
            } else {
                // Export detailed reports with FIXED column cutting issue
                for (const report of reports) {
                    // Check if we need a new page
                    if (yPosition > pageHeight - 150) {
                        doc.addPage();
                        yPosition = 50;
                    }
                    
                    // Report Header
                    doc.setFillColor(240, 248, 255);
                    doc.rect(30, yPosition - 15, pageWidth - 60, 35, 'F');
                    
                    // Report title on left
                    doc.setFontSize(14);
                    doc.setTextColor(46, 139, 87);
                    doc.setFont(undefined, 'bold');
                    doc.text(`${capitalize(report.period)} Report`, 40, yPosition);
                    
                    // Date, Shift, Sender on right with SPECIFIED COLORS
                    doc.setFontSize(10);
                    
                    // Date in #007bff (Blue)
                    doc.setTextColor(0, 123, 255);
                    doc.text(`Date: ${formatDate(report.timestamp)}`, pageWidth - 150, yPosition);
                    
                    // Shift in #ffc107 (Yellow)
                    doc.setTextColor(255, 193, 10);
                    doc.text(`Shift: ${report.shift}`, pageWidth - 150, yPosition + 12);
                    
                    // Sender in #28a745 (Green)
                    doc.setTextColor(40, 167, 69);
                    doc.text(`Sender: ${report.sender}`, pageWidth - 150, yPosition + 24);
                    
                    yPosition += 35;
                    
                    doc.setFontSize(10);
                    doc.setTextColor(0, 0, 0);
                    
                    // Branch data
                    for (const branchData of report.data) {
                        if (yPosition > pageHeight - 100) {
                            doc.addPage();
                            yPosition = 50;
                        }
                        
                        // Branch header with BLUE COLOR
                        doc.setFont(undefined, 'bold');
                        doc.setTextColor(0, 123, 255);
                        doc.setFontSize(12);
                        
                        const branchName = branchData.branch;
                        doc.text(branchName, 50, yPosition);
                        
                        // Calculate the width of the branch name to position subscript
                        const branchNameWidth = doc.getTextWidth(branchName);
                        const subscriptStartX = 50 + branchNameWidth - (2 * 3.5);
                        
                        // Total Cameras as subscript
                        doc.setFont(undefined, 'normal');
                        doc.setTextColor(100, 100, 100);
                        doc.setFontSize(8);
                        doc.text(`Total Cameras: ${branchData.total_cameras}`, subscriptStartX, yPosition + 10);
                        
                        yPosition += 20;
                        
                        // FIXED: Calculate dynamic column widths with proper available space calculation
                        const tableStartX = 50;
                        const tableEndX = pageWidth - 50;
                        const availableWidth = tableEndX - tableStartX;
                        const columnGap = 20; // Equal gap between all columns
                        
                        // Minimum column widths
                        let minCameraWidth = 80;
                        let minStatusWidth = 100;
                        let minDateTimeWidth = 120;
                        let minRemarkWidth = 150;
                        
                        // Calculate required widths based on content
                        let requiredCameraWidth = minCameraWidth;
                        let requiredStatusWidth = minStatusWidth;
                        let requiredDateTimeWidth = minDateTimeWidth;
                        let requiredRemarkWidth = minRemarkWidth;
                        
                        branchData.cameras.forEach(camera => {
                            const cameraWidth = doc.getTextWidth(camera.name || "") + 10;
                            const statusWidth = doc.getTextWidth(camera.problem || "") + 10;
                            const dateTimeWidth = doc.getTextWidth(camera.problem_time ? new Date(camera.problem_time).toLocaleString() : "-") + 10;
                            const remarkWidth = doc.getTextWidth(camera.remark || "-") + 10;
                            
                            requiredCameraWidth = Math.max(requiredCameraWidth, cameraWidth);
                            requiredStatusWidth = Math.max(requiredStatusWidth, statusWidth);
                            requiredDateTimeWidth = Math.max(requiredDateTimeWidth, dateTimeWidth);
                            requiredRemarkWidth = Math.max(requiredRemarkWidth, remarkWidth);
                        });
                        
                        // Calculate total required width
                        const totalRequiredWidth = requiredCameraWidth + requiredStatusWidth + requiredDateTimeWidth + requiredRemarkWidth + (3 * columnGap);
                        
                        // If content fits within available width, use required widths
                        // Otherwise, scale down proportionally
                        let actualCameraWidth, actualStatusWidth, actualDateTimeWidth, actualRemarkWidth;
                        
                        if (totalRequiredWidth <= availableWidth) {
                            // Use required widths - everything fits
                            actualCameraWidth = requiredCameraWidth;
                            actualStatusWidth = requiredStatusWidth;
                            actualDateTimeWidth = requiredDateTimeWidth;
                            actualRemarkWidth = requiredRemarkWidth;
                        } else {
                            // Scale down proportionally
                            const scaleFactor = availableWidth / totalRequiredWidth;
                            actualCameraWidth = Math.max(minCameraWidth, requiredCameraWidth * scaleFactor);
                            actualStatusWidth = Math.max(minStatusWidth, requiredStatusWidth * scaleFactor);
                            actualDateTimeWidth = Math.max(minDateTimeWidth, requiredDateTimeWidth * scaleFactor);
                            actualRemarkWidth = Math.max(minRemarkWidth, requiredRemarkWidth * scaleFactor);
                            
                            // Ensure total doesn't exceed available width (account for rounding errors)
                            const totalActualWidth = actualCameraWidth + actualStatusWidth + actualDateTimeWidth + actualRemarkWidth + (3 * columnGap);
                            if (totalActualWidth > availableWidth) {
                                const adjustment = availableWidth / totalActualWidth;
                                actualCameraWidth *= adjustment;
                                actualStatusWidth *= adjustment;
                                actualDateTimeWidth *= adjustment;
                                actualRemarkWidth *= adjustment;
                            }
                        }
                        
                        // Calculate column positions with equal gaps
                        const cameraCol = tableStartX;
                        const statusCol = cameraCol + actualCameraWidth + columnGap;
                        const dateTimeCol = statusCol + actualStatusWidth + columnGap;
                        const remarkCol = dateTimeCol + actualDateTimeWidth + columnGap;
                        
                        // Verify we're not going beyond page width
                        if (remarkCol + actualRemarkWidth > tableEndX) {
                            // Final adjustment to make everything fit
                            actualRemarkWidth = tableEndX - remarkCol - 5; // 5px margin
                        }
                        
                        // Camera table header
                        doc.setFillColor(248, 249, 250);
                        doc.rect(tableStartX, yPosition - 8, availableWidth, 15, 'F');
                        
                        doc.setFont(undefined, 'bold');
                        doc.setTextColor(0, 0, 0);
                        doc.setFontSize(10);
                        
                        // Header with calculated positions
                        doc.text("Camera", cameraCol, yPosition);
                        doc.text("Status", statusCol, yPosition);
                        doc.text("Date/Time", dateTimeCol, yPosition);
                        doc.text("Remark", remarkCol, yPosition);
                        yPosition += 20;
                        
                        doc.setFont(undefined, 'normal');
                        
                        // Cameras - with properly calculated column widths
                        for (const camera of branchData.cameras) {
                            if (yPosition > pageHeight - 50) {
                                doc.addPage();
                                yPosition = 50;
                                // Re-add table header on new page
                                doc.setFillColor(248, 249, 250);
                                doc.rect(tableStartX, yPosition - 8, availableWidth, 15, 'F');
                                doc.setFont(undefined, 'bold');
                                doc.text("Camera", cameraCol, yPosition);
                                doc.text("Status", statusCol, yPosition);
                                doc.text("Date/Time", dateTimeCol, yPosition);
                                doc.text("Remark", remarkCol, yPosition);
                                yPosition += 20;
                                doc.setFont(undefined, 'normal');
                            }
                            
                            // Camera name
                            const cameraName = camera.name;
                            const cameraLines = doc.splitTextToSize(cameraName, actualCameraWidth);
                            for (let i = 0; i < cameraLines.length; i++) {
                                doc.text(cameraLines[i], cameraCol, yPosition + (i * 12));
                            }
                            
                            // Status with color and auto-wrapping
                            const statusText = camera.problem || "";
                            const statusLines = doc.splitTextToSize(statusText, actualStatusWidth);
                            
                            if (isCameraOffline(camera.problem)) {
                                doc.setTextColor(220, 53, 69);
                            } else {
                                doc.setTextColor(40, 167, 69);
                            }
                            
                            for (let i = 0; i < statusLines.length; i++) {
                                doc.text(statusLines[i], statusCol, yPosition + (i * 12));
                            }
                            doc.setTextColor(0, 0, 0);
                            
                            // Date/Time with wrapping
                            const dateTimeText = camera.problem_time ? new Date(camera.problem_time).toLocaleString() : "-";
                            const dateTimeLines = doc.splitTextToSize(dateTimeText, actualDateTimeWidth);
                            for (let i = 0; i < dateTimeLines.length; i++) {
                                doc.text(dateTimeLines[i], dateTimeCol, yPosition + (i * 12));
                            }
                            
                            // Remark with proper width calculation - NO MORE CUTTING!
                            const remark = camera.remark || "-";
                            const remarkLines = doc.splitTextToSize(remark, actualRemarkWidth);
                            
                            for (let i = 0; i < remarkLines.length; i++) {
                                doc.text(remarkLines[i], remarkCol, yPosition + (i * 12));
                            }
                            
                            // Calculate total height needed for this row
                            const maxLines = Math.max(
                                cameraLines.length, 
                                statusLines.length, 
                                dateTimeLines.length, 
                                remarkLines.length, 
                                1
                            );
                            yPosition += Math.max(15, maxLines * 12);
                        }
                        
                        yPosition += 10;
                        
                        // Incidents section
                        if (branchData.incidents && branchData.incidents.length > 0) {
                            if (yPosition > pageHeight - 150) {
                                doc.addPage();
                                yPosition = 50;
                            }
                            
                            // Incident section header
                            doc.setFillColor(255, 243, 205);
                            doc.rect(40, yPosition - 10, pageWidth - 80, 20, 'F');
                            
                            doc.setFont(undefined, 'bold');
                            doc.setTextColor(255, 107, 53);
                            doc.setFontSize(12);
                            doc.text(`Incidents Report - ${branchData.branch} (${branchData.incidents.length} incidents)`, 50, yPosition);
                            yPosition += 25;
                            
                            for (const incident of branchData.incidents) {
                                const details = incident.details || 'N/A';
                                const description = incident.description || 'No description provided';
                                
                                const detailsLines = doc.splitTextToSize(details, pageWidth - 140);
                                const descLines = doc.splitTextToSize(description, pageWidth - 140);
                                
                                const incidentHeight = 60 + (detailsLines.length * 12) + (descLines.length * 12) + 15;
                                
                                if (yPosition + incidentHeight > pageHeight - 50) {
                                    doc.addPage();
                                    yPosition = 50;
                                }
                                
                                // Incident card
                                doc.setDrawColor(255, 193, 7);
                                doc.setFillColor(255, 248, 225);
                                doc.rect(50, yPosition - 10, pageWidth - 100, incidentHeight, 'FD');
                                
                                // Incident header
                                doc.setFont(undefined, 'bold');
                                doc.setTextColor(220, 53, 69);
                                doc.setFontSize(11);
                                doc.text(`INCIDENT: ${incident.type.toUpperCase()}`, 60, yPosition);
                                
                                // Incident details
                                doc.setFont(undefined, 'bold');
                                doc.setTextColor(0, 0, 0);
                                doc.setFontSize(9);
                                
                                // Camera and Time with equal spacing
                                doc.text(`Camera:`, 60, yPosition + 15);
                                doc.setFont(undefined, 'normal');
                                doc.text(`${incident.camera || 'N/A'}`, 120, yPosition + 15);
                                
                                doc.setFont(undefined, 'bold');
                                doc.text(`Time:`, 300, yPosition + 15);
                                doc.setFont(undefined, 'normal');
                                doc.text(`${incident.time ? new Date(incident.time).toLocaleString() : 'N/A'}`, 340, yPosition + 15);
                                
                                // Details
                                let currentY = yPosition + 30;
                                doc.setFont(undefined, 'bold');
                                doc.text(`Details:`, 60, currentY);
                                doc.setFont(undefined, 'normal');
                                
                                for (let i = 0; i < detailsLines.length; i++) {
                                    doc.text(detailsLines[i], 120, currentY + (i * 12));
                                }
                                currentY += detailsLines.length * 12;
                                
                                // Description with gap
                                currentY += 8;
                                doc.setFont(undefined, 'bold');
                                doc.text(`Description:`, 60, currentY);
                                doc.setFont(undefined, 'normal');
                                
                                for (let i = 0; i < descLines.length; i++) {
                                    doc.text(descLines[i], 120, currentY + 8 + (i * 12));
                                }
                                
                                yPosition += incidentHeight;
                                yPosition += 10;
                            }
                            yPosition += 15;
                        }
                        
                        yPosition += 15;
                    }
                    
                    // Separator between reports
                    doc.setDrawColor(200, 200, 200);
                    doc.setLineWidth(0.5);
                    doc.line(30, yPosition, pageWidth - 30, yPosition);
                    yPosition += 30;
                }
            }
        }
        
        // Add page numbers and developer name to all pages
        const pageCount = doc.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            
            // Page number on right
            doc.setFontSize(7);
            doc.setTextColor(100, 100, 100);
            doc.text(`Page ${i} of ${pageCount}`, pageWidth - 50, pageHeight - 15);
            
            // Developer name on left (italic)
            doc.setFontSize(6);
            doc.setTextColor(100, 100, 100);
            doc.setFont(undefined, 'italic');
            doc.text('made by endakmew addis', 15, pageHeight - 8);
            doc.setFont(undefined, 'normal'); // Reset font style
        }
        
        const timestamp = new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-');
        doc.save(`Bilo'S_CCTV_${timestamp}.pdf`);
        
    } catch (error) {
        console.error('PDF export error:', error);
        alert('Error exporting PDF: ' + error.message);
    } finally {
        // Always restore button
        exportBtn.innerHTML = originalText;
        exportBtn.disabled = false;
    }
}

// Then assign it to the button
document.getElementById('export-pdf-btn').onclick = exportToPDF;

// User tracking functions
function trackUserAction(action, username, details = {}) {
    const userLogs = JSON.parse(localStorage.getItem('cctv_user_logs') || '[]');
    const logEntry = {
        timestamp: new Date().toISOString(),
        action: action,
        username: username,
        userId: details.userId || 'N/A',
        ip: 'N/A',
        userAgent: navigator.userAgent,
        details: details
    };
    userLogs.push(logEntry);
    localStorage.setItem('cctv_user_logs', JSON.stringify(userLogs.slice(-1000)));
}

// Initialize the app
async function loadDataAndRender() {
    try {
        allReports = await getReports();
        populateFilterSelectors(allReports);
        renderReports(document.querySelector('button.active').getAttribute('data-period'));
    } catch (error) {
        console.error("Error loading data:", error);
        alert("Error loading reports data. Please refresh the page.");
    }
}

async function loadReports() {
    const loadingIndicator = document.createElement('div');
    loadingIndicator.innerHTML = '<em>Loading reports...</em>';
    document.getElementById('reports-list').appendChild(loadingIndicator);
    
    allReports = await getReports();
    populateFilterSelectors(allReports);
    renderReports('all');
}

// Make functions globally available for onclick handlers
window.deleteReport = deleteReport;
window.deleteCamera = deleteCamera;
window.toggleIncidents = toggleIncidents;


// Add this at the top of your script.js or in display.html script
let currentUserPermissions = {
    canDelete: false,
    canEdit: false,
    role: 'viewer'
};

// Check user permissions when page loads
auth.onAuthStateChanged(async (user) => {
    if (user) {
        try {
            const userDoc = await db.collection('users').doc(user.uid).get();
            if (userDoc.exists) {
                const userData = userDoc.data();
                currentUserPermissions = {
                    canDelete: userData.role === 'admin',
                    canEdit: userData.role === 'admin',
                    role: userData.role
                };
                
                // Show admin panel button if user is admin
                if (userData.role === 'admin') {
                    document.getElementById('admin-panel-btn').style.display = 'block';
                }
                
                applyUserPermissions();
            }
        } catch (error) {
            console.error('Error checking user permissions:', error);
        }
    }
});

// Secure delete function
function secureDeleteReport(reportId, reportTitle = 'this report') {
    if (!currentUserPermissions.canDelete) {
        alert('❌ To delete reports, you must have admin privileges. Please contact administrator.');
        return false;
    }
    
    // Proceed with deletion (only for admin users)
    if (confirm(`Are you sure you want to delete "${reportTitle}"?`)) {
        deleteReport(reportId); // Your existing delete function
    }
    return true;
}

// Apply permissions to UI
function applyUserPermissions() {
    // Hide or disable delete buttons for viewers
    const deleteButtons = document.querySelectorAll('.delete-btn, [onclick*="deleteReport"]');
    
    deleteButtons.forEach(button => {
        if (!currentUserPermissions.canDelete) {
            button.style.display = 'none';
        }
    });
    
    // Update existing delete functions to use secureDeleteReport
}

// Admin panel button functionality
document.getElementById('admin-panel-btn').addEventListener('click', function() {
    window.location.href = 'admin.html';
});