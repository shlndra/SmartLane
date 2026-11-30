/* ============================================
   SmartLane — Live Road Mode
   Dual-mode: Socket.io (local) / Firebase (Vercel)
   ============================================ */

// ---- State ----
let map = null;
let liveInitialized = false;
let userMarker = null;
let zoneMarker = null;
let zoneCircle = null;
let zoneLat = null;
let zoneLng = null;
let zoneRadius = 500;
let zoneLanes = 4;
let gpsWatchId = null;
let userLat = null;
let userLng = null;

let dashSocket = null;
let firebaseDB = null;
let connectionMode = null; // 'socket' or 'firebase'

let realVehicles = new Map();
let liveStats = { total: 0, detected: 0, sorted: 0, passed: 0 };
let liveClassCounts = { small: 0, medium: 0, large: 0, heavy: 0 };

const CATEGORY_COLORS = {
    small: '#2e7d32',
    medium: '#1565c0',
    large: '#e65100',
    heavy: '#b71c1c',
};

const _LIVE_VEHICLE_TYPES = {
    // Small
    cycle:     { emoji: '🚲', label: 'Bicycle',     category: 'small',  color: '#2e7d32' },
    escooter:  { emoji: '🛴', label: 'E-Scooter',   category: 'small',  color: '#2e7d32' },
    bike:      { emoji: '🏍️', label: 'Motorcycle',  category: 'small',  color: '#2e7d32' },
    scooty:    { emoji: '🛵', label: 'Scooty',      category: 'small',  color: '#2e7d32' },
    // Medium
    auto:      { emoji: '🛺', label: 'Auto',        category: 'medium', color: '#1565c0' },
    erickshaw: { emoji: '🔋', label: 'E-Rickshaw',  category: 'medium', color: '#1565c0' },
    car:       { emoji: '🚗', label: 'Car',         category: 'medium', color: '#1565c0' },
    taxi:      { emoji: '🚕', label: 'Taxi',        category: 'medium', color: '#1565c0' },
    suv:       { emoji: '🚙', label: 'SUV',         category: 'medium', color: '#1565c0' },
    // Large
    van:       { emoji: '🚐', label: 'Van',         category: 'large',  color: '#e65100' },
    minibus:   { emoji: '🚌', label: 'Mini Bus',    category: 'large',  color: '#e65100' },
    ambulance: { emoji: '🚑', label: 'Ambulance',   category: 'large',  color: '#e65100' },
    pickup:    { emoji: '🛻', label: 'Pickup',      category: 'large',  color: '#e65100' },
    // Heavy
    bus:       { emoji: '🚌', label: 'Bus',         category: 'heavy',  color: '#b71c1c' },
    truck:     { emoji: '🚛', label: 'Truck',       category: 'heavy',  color: '#b71c1c' },
    tractor:   { emoji: '🚜', label: 'Tractor',     category: 'heavy',  color: '#b71c1c' },
    tanker:    { emoji: '🛢️', label: 'Tanker',      category: 'heavy',  color: '#b71c1c' },
    trailer:   { emoji: '🚛', label: 'Trailer',     category: 'heavy',  color: '#b71c1c' },
};

function getLiveEffectiveLane(category, lanes = zoneLanes) {
    if (lanes === 2) return (category === 'small' || category === 'medium') ? 1 : 2;
    if (lanes === 3) {
        if (category === 'small') return 1;
        if (category === 'medium') return 2;
        return 3;
    }
    const map4 = { small: 1, medium: 2, large: 3, heavy: 4 };
    return map4[category] || 2;
}

function getLiveVehicleInfo(vehicleOrType) {
    const isObj = typeof vehicleOrType === 'object' && vehicleOrType !== null;
    const typeKey = isObj ? vehicleOrType.type : vehicleOrType;
    const reg = _LIVE_VEHICLE_TYPES[typeKey];
    const category = (reg && reg.category) || (isObj && vehicleOrType.category) || 'medium';
    const color = CATEGORY_COLORS[category] || '#1565c0';
    return {
        emoji: (reg && reg.emoji) || (isObj && vehicleOrType.emoji) || '🚙',
        label: (reg && reg.label) || (isObj && vehicleOrType.label) || typeKey || 'Vehicle',
        category,
        color,
        lane: getLiveEffectiveLane(category, zoneLanes),
    };
}

function escapeLiveHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

// Backwards-compatible Proxy
const LIVE_VEHICLE_TYPES = new Proxy(_LIVE_VEHICLE_TYPES, {
    get(target, key) {
        return getLiveVehicleInfo(key);
    }
});

// ---- Map Vehicle Icons ----
function createVehicleIcon(vehicleOrType, detected) {
    const info = getLiveVehicleInfo(vehicleOrType);
    const size = detected ? 40 : 34;
    const border = detected ? '3px solid #00d4ff' : '2px solid #fff';
    const shadow = detected
        ? '0 0 18px rgba(0,212,255,0.7), 0 2px 8px rgba(0,0,0,0.5)'
        : '0 2px 8px rgba(0,0,0,0.5)';

    return L.divIcon({
        className: 'map-vehicle-icon',
        html: `<div style="
            background:${info.color};
            width:${size}px; height:${size}px;
            border-radius:50%;
            display:flex; align-items:center; justify-content:center;
            font-size:${detected ? 20 : 17}px;
            border:${border};
            box-shadow:${shadow};
            transition:all 0.3s;
        ">${info.emoji}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
    });
}

// ---- Detect Connection Mode ----
function detectMode() {
    if (typeof io !== 'undefined') {
        connectionMode = 'socket';
        console.log('🔌 Using Socket.io (local server)');
    } else if (typeof firebase !== 'undefined' && typeof firebaseConfig !== 'undefined' && firebaseConfig.apiKey !== 'YOUR_API_KEY') {
        connectionMode = 'firebase';
        console.log('🔥 Using Firebase (Vercel deployment)');
    } else {
        connectionMode = null;
        console.warn('⚠️ No real-time backend available. Configure Firebase or run the local server.');
    }
    return connectionMode;
}

// ---- Initialize Live Mode ----
function initLiveMode() {
    if (liveInitialized) {
        setTimeout(() => map.invalidateSize(), 100);
        return;
    }
    liveInitialized = true;

    const defaultLat = 20.5937;
    const defaultLng = 78.9629;

    map = L.map('map', { zoomControl: true, attributionControl: true }).setView([defaultLat, defaultLng], 15);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
    }).addTo(map);

    map.getPane('tilePane').style.filter = 'invert(1) hue-rotate(180deg) brightness(0.8) contrast(1.2)';
    setTimeout(() => map.invalidateSize(), 200);

    map.on('click', (e) => placeZone(e.latlng.lat, e.latlng.lng));

    startGPS();

    // Connect to real-time backend
    const mode = detectMode();
    if (mode === 'socket') {
        connectSocket();
    } else if (mode === 'firebase') {
        connectFirebase();
    }

    setInterval(updateLiveDetection, 1000);

    // Show unified single-URL driver link
    const driverLink = window.location.origin + '/#driver';
    document.getElementById('driver-link').textContent = driverLink;
}

// ============================================
//  MODE 1: SOCKET.IO (Local Development)
// ============================================
function connectSocket() {
    dashSocket = io(window.location.origin, { query: { role: 'dashboard' } });

    dashSocket.on('connect', () => console.log('📊 Dashboard connected via Socket.io'));

    dashSocket.on('vehicles:all', (vehicles) => {
        vehicles.forEach(v => addRealVehicle(v.id, v));
        updateConnectedCount();
    });

    dashSocket.on('vehicle:joined', (data) => {
        addRealVehicle(data.id, data);
        updateConnectedCount();
    });

    dashSocket.on('vehicle:update', (data) => {
        updateRealVehicle(data.id, data);
    });

    dashSocket.on('vehicle:left', (data) => {
        removeRealVehicle(data.id);
        updateConnectedCount();
    });

    dashSocket.on('zone:update', (data) => {
        if (data && data.lat && (zoneLat === null || Math.abs(zoneLat - data.lat) > 0.00001 || Math.abs(zoneLng - data.lng) > 0.00001 || zoneRadius !== data.radius || zoneLanes !== (data.lanes || 4))) {
            renderZoneOnMap(data.lat, data.lng, data.radius || 500, data.lanes || 4, false);
        }
    });

    dashSocket.on('zone:removed', () => {
        clearZoneFromMap();
    });
}

// ============================================
//  MODE 2: FIREBASE (Vercel Deployment)
// ============================================
function connectFirebase() {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    firebaseDB = firebase.database();

    const vehiclesRef = firebaseDB.ref('vehicles');

    // Listen for drivers joining / updating GPS
    vehiclesRef.on('child_added', (snap) => {
        const data = snap.val();
        if (data) addRealVehicle(snap.key, data);
        updateConnectedCount();
    });

    vehiclesRef.on('child_changed', (snap) => {
        const data = snap.val();
        if (data) updateRealVehicle(snap.key, data);
    });

    vehiclesRef.on('child_removed', (snap) => {
        removeRealVehicle(snap.key);
        updateConnectedCount();
    });

    // Sync existing/remote zone across dashboards
    firebaseDB.ref('zone').on('value', (snap) => {
        const data = snap.val();
        if (data && data.lat) {
            const incomingLanes = data.lanes || 4;
            if (zoneLat === null || Math.abs(zoneLat - data.lat) > 0.00001 || Math.abs(zoneLng - data.lng) > 0.00001 || zoneRadius !== data.radius || zoneLanes !== incomingLanes) {
                renderZoneOnMap(data.lat, data.lng, data.radius || 500, incomingLanes, false);
            }
        } else if (zoneLat !== null) {
            clearZoneFromMap();
        }
    });
}

// ============================================
//  Vehicle Management (shared for both modes)
// ============================================
function addRealVehicle(id, data) {
    if (realVehicles.has(id)) return;

    const info = getLiveVehicleInfo(data);

    const vehicle = {
        id: id,
        type: data.type,
        category: info.category,
        label: info.label,
        emoji: info.emoji,
        name: data.name || 'Driver',
        lat: data.lat,
        lng: data.lng,
        speed: data.speed || 0,
        marker: null,
        detected: false,
        sorted: false,
        eta: null,
    };

    if (data.lat !== null && data.lat !== undefined) {
        vehicle.marker = L.marker([data.lat, data.lng], {
            icon: createVehicleIcon(vehicle, false),
            zIndexOffset: 500,
        }).addTo(map)
          .bindPopup(`${info.emoji} <strong>${escapeLiveHtml(vehicle.name)}</strong><br>Type: ${escapeLiveHtml(info.label)} | Lane ${info.lane}`);
    }

    realVehicles.set(id, vehicle);
    liveClassCounts[info.category] = (liveClassCounts[info.category] || 0) + 1;
    liveStats.total++;
    updateLiveDashboard();
}

function updateRealVehicle(id, data) {
    let vehicle = realVehicles.get(id);

    if (!vehicle) {
        addRealVehicle(id, data);
        vehicle = realVehicles.get(id);
        if (!vehicle) return;
    }

    if (data.type && data.type !== vehicle.type) {
        const oldCat = vehicle.category;
        const nextInfo = getLiveVehicleInfo(data);
        if (liveClassCounts[oldCat] > 0) liveClassCounts[oldCat]--;
        liveClassCounts[nextInfo.category] = (liveClassCounts[nextInfo.category] || 0) + 1;
        vehicle.type = data.type;
        vehicle.category = nextInfo.category;
        vehicle.label = nextInfo.label;
        vehicle.emoji = nextInfo.emoji;
        if (vehicle.marker) vehicle.marker.setIcon(createVehicleIcon(vehicle, vehicle.detected));
    }

    vehicle.lat = data.lat;
    vehicle.lng = data.lng;
    vehicle.speed = data.speed || 0;
    if (data.name) vehicle.name = data.name;
    if (data.category) vehicle.category = data.category;
    if (data.label) vehicle.label = data.label;
    if (data.emoji) vehicle.emoji = data.emoji;

    const info = getLiveVehicleInfo(vehicle);

    if (vehicle.marker && data.lat !== null && data.lat !== undefined) {
        vehicle.marker.setLatLng([data.lat, data.lng]);
        vehicle.marker.setPopupContent(`${info.emoji} <strong>${escapeLiveHtml(vehicle.name)}</strong><br>Type: ${escapeLiveHtml(info.label)} | Lane ${info.lane}`);
    } else if (data.lat !== null && data.lat !== undefined) {
        vehicle.marker = L.marker([data.lat, data.lng], {
            icon: createVehicleIcon(vehicle, vehicle.detected),
            zIndexOffset: 500,
        }).addTo(map)
          .bindPopup(`${info.emoji} <strong>${escapeLiveHtml(vehicle.name)}</strong><br>Type: ${escapeLiveHtml(info.label)} | Lane ${info.lane}`);
    }

    updateLiveDashboard();
}

function removeRealVehicle(id) {
    const vehicle = realVehicles.get(id);
    if (!vehicle) return;

    if (vehicle.marker && map.hasLayer(vehicle.marker)) map.removeLayer(vehicle.marker);
    if (liveClassCounts[vehicle.category] > 0) liveClassCounts[vehicle.category]--;
    liveStats.passed++;

    realVehicles.delete(id);
    updateLiveDashboard();
}

// ---- Detection Zone Logic ----
function updateLiveDetection() {
    if (zoneLat === null) {
        liveStats.detected = 0;
        liveStats.sorted = 0;
        return;
    }

    let detectedCount = 0;
    let sortedCount = 0;
    const innerSortedRadius = Math.max(60, zoneRadius * 0.25);

    realVehicles.forEach((vehicle) => {
        if (vehicle.lat === null || vehicle.lat === undefined) return;

        const dist = haversineDistance(vehicle.lat, vehicle.lng, zoneLat, zoneLng);
        const wasDetected = vehicle.detected;

        if (dist <= zoneRadius) {
            vehicle.detected = true;
            detectedCount++;
            vehicle.sorted = dist <= innerSortedRadius;
            if (vehicle.sorted) sortedCount++;

            vehicle.eta = vehicle.speed > 1
                ? Math.max(0, Math.round(dist / (vehicle.speed / 3.6)))
                : Math.round(dist / 10);

            if (!wasDetected && vehicle.marker) {
                vehicle.marker.setIcon(createVehicleIcon(vehicle, true));
            }
        } else {
            vehicle.detected = false;
            vehicle.sorted = false;
            vehicle.eta = null;
            if (wasDetected && vehicle.marker) {
                vehicle.marker.setIcon(createVehicleIcon(vehicle, false));
            }
        }
    });

    liveStats.detected = detectedCount;
    liveStats.sorted = sortedCount;
    updateLiveDashboard();
}

function haversineDistance(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ---- GPS for Dashboard ----
function startGPS() {
    const statusEl = document.getElementById('gps-status');
    const coordsEl = document.getElementById('gps-coords');
    const accuracyEl = document.getElementById('gps-accuracy');

    if (!navigator.geolocation) {
        statusEl.textContent = '❌ GPS not supported';
        statusEl.className = 'gps-status error';
        onGPSPosition(20.5937, 78.9629);
        return;
    }

    statusEl.textContent = '📡 Acquiring GPS...';
    gpsWatchId = navigator.geolocation.watchPosition(
        (pos) => {
            userLat = pos.coords.latitude;
            userLng = pos.coords.longitude;
            statusEl.textContent = '📡 GPS Connected';
            statusEl.className = 'gps-status connected';
            coordsEl.textContent = `${userLat.toFixed(5)}, ${userLng.toFixed(5)}`;
            accuracyEl.textContent = `Accuracy: ${Math.round(pos.coords.accuracy)}m`;
            onGPSPosition(userLat, userLng);
        },
        () => {
            statusEl.textContent = '⚠️ GPS denied — using default';
            statusEl.className = 'gps-status error';
            onGPSPosition(20.5937, 78.9629);
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
}

function onGPSPosition(lat, lng) {
    if (!map) return;
    if (userMarker) {
        userMarker.setLatLng([lat, lng]);
    } else {
        const userIcon = L.divIcon({
            className: 'user-marker',
            html: `<div style="width:18px;height:18px;background:#00d4ff;border:3px solid #fff;border-radius:50%;box-shadow:0 0 15px rgba(0,212,255,0.6);"></div>`,
            iconSize: [18, 18], iconAnchor: [9, 9],
        });
        userMarker = L.marker([lat, lng], { icon: userIcon, zIndexOffset: 1000 })
            .addTo(map).bindPopup('📍 You (Dashboard)');
        map.setView([lat, lng], 16);
    }
}

// ---- Zone Management ----
function syncZoneButtons(radius, lanes) {
    const slider = document.getElementById('radius-slider');
    const rLabel = document.getElementById('radius-label');
    if (slider) slider.value = radius;
    if (rLabel) rLabel.textContent = radius + 'm';

    document.querySelectorAll('[data-live-lanes]').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.liveLanes) === lanes);
    });
}

function broadcastZone() {
    if (zoneLat === null) return;
    const payload = { lat: zoneLat, lng: zoneLng, radius: zoneRadius, lanes: zoneLanes };
    if (connectionMode === 'socket' && dashSocket) {
        dashSocket.emit('zone:set', payload);
    } else if (connectionMode === 'firebase' && firebaseDB) {
        firebaseDB.ref('zone').set(payload);
    }
}

function renderZoneOnMap(lat, lng, radius = zoneRadius, lanes = zoneLanes, shouldBroadcast = true) {
    zoneLat = lat;
    zoneLng = lng;
    zoneRadius = radius;
    zoneLanes = lanes;
    syncZoneButtons(zoneRadius, zoneLanes);

    if (zoneMarker) map.removeLayer(zoneMarker);
    if (zoneCircle) map.removeLayer(zoneCircle);

    const zoneIcon = L.divIcon({
        className: 'zone-marker',
        html: `<div style="width:28px;height:28px;background:#4caf50;border:3px solid #fff;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 0 15px rgba(76,175,80,0.5);">🏁</div>`,
        iconSize: [28, 28], iconAnchor: [14, 14],
    });

    zoneMarker = L.marker([lat, lng], { icon: zoneIcon, zIndexOffset: 900 })
        .addTo(map)
        .bindPopup(`🏁 <strong>Zone / Checkpoint</strong><br>${zoneLanes}-Lane Road | Radius: ${zoneRadius}m`)
        .openPopup();

    zoneCircle = L.circle([lat, lng], {
        radius: zoneRadius, color: '#00d4ff', fillColor: '#00d4ff',
        fillOpacity: 0.08, weight: 2, dashArray: '8 6',
    }).addTo(map);

    map.fitBounds(zoneCircle.getBounds().pad(0.3));

    if (shouldBroadcast) broadcastZone();
    updateLiveDetection();
}

function clearZoneFromMap() {
    if (zoneMarker) { map.removeLayer(zoneMarker); zoneMarker = null; }
    if (zoneCircle) { map.removeLayer(zoneCircle); zoneCircle = null; }
    zoneLat = null; zoneLng = null;
    updateLiveDetection();
    updateLiveDashboard();
}

function placeZone(lat, lng) {
    renderZoneOnMap(lat, lng, zoneRadius, zoneLanes, true);
}

function liveRemoveZone() {
    clearZoneFromMap();
    if (connectionMode === 'socket' && dashSocket) dashSocket.emit('zone:remove');
    else if (connectionMode === 'firebase' && firebaseDB) firebaseDB.ref('zone').remove();
}

function liveUpdateLanes(lanes) {
    zoneLanes = lanes;
    syncZoneButtons(zoneRadius, zoneLanes);

    // Refresh marker popups & dashboard lane numbers
    realVehicles.forEach((vehicle) => {
        const info = getLiveVehicleInfo(vehicle);
        if (vehicle.marker) {
            vehicle.marker.setPopupContent(`${info.emoji} <strong>${escapeLiveHtml(vehicle.name)}</strong><br>Type: ${escapeLiveHtml(info.label)} | Lane ${info.lane}`);
        }
    });
    if (zoneMarker) {
        zoneMarker.setPopupContent(`🏁 <strong>Zone / Checkpoint</strong><br>${zoneLanes}-Lane Road | Radius: ${zoneRadius}m`);
    }

    broadcastZone();
    updateLiveDashboard();
}

function liveUpdateRadius(val) {
    zoneRadius = parseInt(val);
    document.getElementById('radius-label').textContent = val + 'm';
    if (zoneCircle && zoneLat !== null) {
        zoneCircle.setRadius(zoneRadius);
        map.fitBounds(zoneCircle.getBounds().pad(0.3));
    }
    if (zoneMarker) {
        zoneMarker.setPopupContent(`🏁 <strong>Zone / Checkpoint</strong><br>${zoneLanes}-Lane Road | Radius: ${zoneRadius}m`);
    }
    broadcastZone();
    updateLiveDetection();
}

function liveCenterOnUser() {
    if (userLat !== null && map) map.setView([userLat, userLng], 16);
}

// ---- Copy Driver Link ----
function copyDriverLink(btn) {
    const link = window.location.origin + '/#driver';
    const targetBtn = btn || document.querySelector('button[onclick*="copyDriverLink"]');
    navigator.clipboard.writeText(link).then(() => {
        if (targetBtn) {
            targetBtn.textContent = '✅ Copied!';
            setTimeout(() => { targetBtn.textContent = '📋 Copy Driver Link'; }, 2000);
        }
    }).catch(() => prompt('Copy this link:', link));
}

// ---- Connected Count ----
function updateConnectedCount() {
    const count = realVehicles.size;
    const el = document.getElementById('connected-count');
    if (el) {
        el.textContent = count === 0 ? '⏳ Waiting for drivers...' : `✅ ${count} driver${count > 1 ? 's' : ''} connected`;
        el.style.color = count > 0 ? '#4caf50' : '#ffd600';
    }
}

// ---- Dashboard UI Updates ----
function updateLiveDashboard() {
    document.getElementById('live-stat-total').textContent = realVehicles.size;
    document.getElementById('live-stat-detected').textContent = liveStats.detected;
    document.getElementById('live-stat-sorted').textContent = liveStats.sorted;
    document.getElementById('live-stat-passed').textContent = liveStats.passed;

    document.getElementById('live-count-bike').textContent = liveClassCounts.small;
    document.getElementById('live-count-car').textContent = liveClassCounts.medium;
    document.getElementById('live-count-van').textContent = liveClassCounts.large;
    document.getElementById('live-count-truck').textContent = liveClassCounts.heavy;

    const listEl = document.getElementById('live-vehicle-list');
    const approaching = [];
    realVehicles.forEach(v => { if (v.detected) approaching.push(v); });

    if (zoneLat === null) {
        listEl.innerHTML = '<p class="empty-msg">📌 Click on the map to place a detection zone</p>';
    } else if (realVehicles.size === 0) {
        listEl.innerHTML = `<p class="empty-msg">📱 No drivers connected<br><br>Share the driver link to see real vehicles here</p>`;
    } else if (approaching.length === 0) {
        listEl.innerHTML = `<p class="empty-msg">✅ ${realVehicles.size} driver(s) online<br>None in detection range yet</p>`;
    } else {
        listEl.innerHTML = approaching
            .sort((a, b) => (a.eta ?? 99) - (b.eta ?? 99))
            .map(v => {
                const vInfo = getLiveVehicleInfo(v);
                return `
                <div class="vl-item detected">
                    <span class="vl-emoji">${vInfo.emoji}</span>
                    <div class="vl-info">
                        <div class="vl-type">${escapeLiveHtml(v.name)}</div>
                        <div class="vl-lane">→ Lane ${vInfo.lane} (${escapeLiveHtml(vInfo.label)})</div>
                    </div>
                    <span class="vl-eta">${v.sorted ? '✅' : (v.eta !== null ? v.eta + 's' : '—')}</span>
                </div>`;
            }).join('');
    }
    updateConnectedCount();
}
