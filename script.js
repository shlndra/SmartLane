/* ============================================
   SmartLane — Demo Mode + Mode Switching
   ============================================ */

// ---- Current Mode ----
let currentMode = 'demo';

function switchMode(mode) {
    if (!document.getElementById(mode + '-mode')) return;
    currentMode = mode;

    // Toggle mode content visibility
    document.querySelectorAll('.mode-content').forEach(el => el.classList.remove('active'));
    document.getElementById(mode + '-mode').classList.add('active');

    // Toggle mode button active state
    document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
    const activeBtn = document.getElementById('btn-' + mode + '-mode');
    if (activeBtn) activeBtn.classList.add('active');

    // Sync URL hash for seamless single-link sharing
    if (window.location.hash !== '#' + mode) {
        history.replaceState(null, '', mode === 'demo' ? window.location.pathname : '#' + mode);
    }

    // Initialize live mode map on first switch
    if (mode === 'live' && typeof initLiveMode === 'function') {
        initLiveMode();
    }
    // Initialize driver hub map on switch
    if (mode === 'driver' && typeof initDriverHub === 'function') {
        initDriverHub();
    }
}

// ---- Clock ----
function updateClock() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    document.getElementById('clock').textContent = `${h}:${m}:${s}`;
}
setInterval(updateClock, 1000);
updateClock();


/* ============================================
   DEMO MODE — Simulation Logic
   ============================================ */

const CONFIG = {
    spawnInterval: 2000,
    baseSpeed: 1.2,
    speedMultiplier: 2,
    detectionLinePercent: 0.48,
    sortedZonePercent: 0.25,
    maxVehiclesOnRoad: 20,
    roadLanes: 4,
};

const VEHICLE_TYPES = {
    // Small (Lane 1)
    bike:      { emoji: '🏍️', label: 'Bike',      category: 'small',  width: 28, color: '#2e7d32' },
    scooty:    { emoji: '🛵', label: 'Scooty',    category: 'small',  width: 28, color: '#2e7d32' },
    cycle:     { emoji: '🚲', label: 'Bicycle',   category: 'small',  width: 26, color: '#2e7d32' },

    // Medium (Lane 2)
    car:       { emoji: '🚗', label: 'Car',       category: 'medium', width: 36, color: '#1565c0' },
    auto:      { emoji: '🛺', label: 'Auto',      category: 'medium', width: 34, color: '#00897b' },
    taxi:      { emoji: '🚕', label: 'Taxi',      category: 'medium', width: 36, color: '#f57f17' },

    // Large (Lane 3)
    van:       { emoji: '🚐', label: 'Van/Tempo', category: 'large',  width: 40, color: '#e65100' },
    ambulance: { emoji: '🚑', label: 'Ambulance', category: 'large',  width: 40, color: '#ffffff' },
    pickup:    { emoji: '🛻', label: 'Pickup',    category: 'large',  width: 40, color: '#ef6c00' },

    // Heavy (Lane 4)
    truck:     { emoji: '🚛', label: 'Truck',     category: 'heavy',  width: 44, color: '#b71c1c' },
    bus:       { emoji: '🚌', label: 'Bus',       category: 'heavy',  width: 44, color: '#c62828' },
    tractor:   { emoji: '🚜', label: 'Tractor',   category: 'heavy',  width: 42, color: '#ad1457' },
};

const TYPE_KEYS = Object.keys(VEHICLE_TYPES);

const DEMO_LANE_CONFIGS = {
    4: [
        { label: '🏍️ L1: Small',  cls: 'bike-lane' },
        { label: '🚗 L2: Medium', cls: 'car-lane' },
        { label: '🚐 L3: Large',  cls: 'van-lane' },
        { label: '🚛 L4: Heavy',  cls: 'truck-lane' },
    ],
    3: [
        { label: '🏍️ L1: Small',         cls: 'bike-lane' },
        { label: '🚗 L2: Medium',        cls: 'car-lane' },
        { label: '🚐🚛 L3: Large & Heavy', cls: 'mixed-heavy-lane' },
    ],
    2: [
        { label: '🏍️🚗 L1: Light & Fast', cls: 'mixed-light-lane' },
        { label: '🚐🚛 L2: Large & Heavy', cls: 'mixed-heavy-lane' },
    ]
};

function getDemoLaneIndex(category, laneCount = CONFIG.roadLanes) {
    if (laneCount === 2) {
        return (category === 'small' || category === 'medium') ? 0 : 1;
    }
    if (laneCount === 3) {
        if (category === 'small') return 0;
        if (category === 'medium') return 1;
        return 2;
    }
    const map4 = { small: 0, medium: 1, large: 2, heavy: 3 };
    return map4[category] ?? 1;
}

let vehicles = [];
let vehicleIdCounter = 0;
let autoSpawning = false;
let autoSpawnTimer = null;
let animFrameId = null;
let stats = { total: 0, detected: 0, sorted: 0, passed: 0 };
let classCounts = { small: 0, medium: 0, large: 0, heavy: 0 };

const roadEl = document.getElementById('road');
const vehicleListEl = document.getElementById('vehicle-list');

// Vehicle speeds by type (Bikes/Cars faster, Trucks slower)
const VEHICLE_SPEED_FACTORS = {
    cycle: 0.9,
    bike: 1.35,
    scooty: 1.1,
    car: 1.25,
    taxi: 1.2,
    auto: 1.05,
    ambulance: 1.45,
    van: 1.0,
    pickup: 1.05,
    bus: 0.85,
    truck: 0.75,
    tractor: 0.65
};

// ---- Vehicle Class ----
class Vehicle {
    constructor(type) {
        this.id = ++vehicleIdCounter;
        this.type = type;
        this.info = VEHICLE_TYPES[type] || VEHICLE_TYPES.car;
        this.width = this.info.width || 38;
        this.roadWidth = roadEl.clientWidth || 500;
        this.roadHeight = roadEl.clientHeight || 540;

        // Spawn across road randomly while avoiding direct spawn overlap
        let spawnX = Math.random() * Math.max(40, this.roadWidth - this.width - 20) + 10;
        let spawnY = this.roadHeight + 20 + Math.random() * 35;
        for (const other of vehicles) {
            if (!other.passed && Math.abs(other.y - spawnY) < 70 && Math.abs(other.x - spawnX) < 48) {
                spawnY = Math.max(spawnY, other.y + 75);
            }
        }

        this.x = spawnX;
        this.y = spawnY;
        this.vx = 0;
        this.vy = 0;
        this.rotation = 0;
        this.yielding = false;

        this.targetLane = getDemoLaneIndex(this.info.category, CONFIG.roadLanes);
        this.targetX = this.computeTargetX();

        this.detected = false;
        this.sorted = false;
        this.passed = false;
        this.eta = null;
        this.speedFactor = VEHICLE_SPEED_FACTORS[type] || 1.0;
        this.detectionY = this.roadHeight * CONFIG.detectionLinePercent;
        this.sortedY = this.roadHeight * CONFIG.sortedZonePercent;

        this.element = this.createElement();
        roadEl.appendChild(this.element);

        stats.total++;
        classCounts[this.info.category] = (classCounts[this.info.category] || 0) + 1;
    }

    computeTargetX() {
        const laneWidth = this.roadWidth / CONFIG.roadLanes;
        return this.targetLane * laneWidth + (laneWidth / 2) - (this.width / 2);
    }

    createElement() {
        const el = document.createElement('div');
        el.className = `vehicle type-${this.type}`;
        el.innerHTML = `<span>${this.info.emoji}</span><span class="v-tag"></span>`;
        el.style.left = this.x + 'px';
        el.style.top = this.y + 'px';
        el.title = `${this.info.label} #${this.id}`;
        return el;
    }

    update(allVehicles) {
        if (this.passed) return;

        // Keep target synchronized with active road lane configuration
        this.targetLane = getDemoLaneIndex(this.info.category, CONFIG.roadLanes);
        this.targetX = this.computeTargetX();

        // Base speed with individual vehicle variation
        let currentSpeed = CONFIG.baseSpeed * CONFIG.speedMultiplier * this.speedFactor;

        // Collision avoidance: check vehicle directly ahead in same path / close proximity
        for (let other of allVehicles) {
            if (other.id !== this.id && !other.passed) {
                const dy = this.y - other.y;
                const centerDx = Math.abs((this.x + this.width / 2) - (other.x + other.width / 2));
                if (dy > 0 && dy < 72 && centerDx < 32) {
                    // Slow down smoothly to match lead vehicle
                    currentSpeed = Math.min(currentSpeed, Math.max(0.3, other.vy * 0.92));
                }
            }
        }

        this.vy = currentSpeed;
        this.y -= this.vy;

        // GPS Detection Trigger
        if (!this.detected && this.y <= this.detectionY) {
            this.detected = true;
            this.element.classList.add('detected');
            stats.detected++;
        }

        // Realistic Anti-Overtake & Gap-Acceptance Lane Change
        this.yielding = false;
        if (this.detected && !this.sorted) {
            const laneCount = CONFIG.roadLanes;
            const laneWidth = this.roadWidth / laneCount;
            const centerX = this.x + (this.width / 2);
            const currentLane = Math.max(0, Math.min(laneCount - 1, Math.floor(centerX / laneWidth)));
            const targetLane = this.targetLane;

            // Step one adjacent lane at a time (never sweep across multiple lanes)
            let stepLane = currentLane;
            if (currentLane < targetLane) stepLane = currentLane + 1;
            else if (currentLane > targetLane) stepLane = currentLane - 1;

            const intermediateTargetX = stepLane * laneWidth + (laneWidth / 2) - (this.width / 2);
            const dx = intermediateTargetX - this.x;

            let gapSafe = true;
            let vehicleBlockingAhead = false;

            if (stepLane !== currentLane || Math.abs(dx) > 6) {
                for (let other of allVehicles) {
                    if (other.id !== this.id && !other.passed) {
                        const otherCenter = other.x + (other.width / 2);
                        const otherLane = Math.max(0, Math.min(laneCount - 1, Math.floor(otherCenter / laneWidth)));
                        if (otherLane === stepLane && stepLane !== currentLane) {
                            const distY = this.y - other.y; // >0 means other is ahead
                            if (Math.abs(distY) < 60) {
                                gapSafe = false;
                                if (distY > 0) vehicleBlockingAhead = true;
                            }
                        }
                    }
                }
            }

            if (!gapSafe) {
                this.yielding = true;
                if (vehicleBlockingAhead) {
                    // Yield gently so lead vehicle pulls ahead and we merge behind it
                    this.vy *= 0.82;
                }
                this.rotation = 0;
                this.element.classList.add('yielding');
                this.element.classList.remove('indicating-left', 'indicating-right');
            } else if (Math.abs(dx) > 2.5) {
                this.element.classList.remove('yielding');
                const steerSpeed = Math.min(Math.abs(dx) * 0.045, 2.1) * Math.sign(dx);
                this.x += steerSpeed;
                this.rotation = steerSpeed * 3.8;

                if (steerSpeed < 0) {
                    this.element.classList.add('indicating-left');
                    this.element.classList.remove('indicating-right');
                } else {
                    this.element.classList.add('indicating-right');
                    this.element.classList.remove('indicating-left');
                }
            } else {
                this.x = intermediateTargetX;
                this.rotation = 0;
                this.element.classList.remove('yielding', 'indicating-left', 'indicating-right');
            }

            const pixelsToZone = this.y - this.sortedY;
            const pixelsPerSecond = Math.max(1, this.vy) * 60;
            this.eta = Math.max(0, Math.round(pixelsToZone / pixelsPerSecond));
            this.element.querySelector('.v-tag').textContent = this.yielding ? '⏸' : (this.eta + 's');
        }

        // Fully sorted into designated final lane
        if (!this.sorted && this.y <= this.sortedY + 20 && Math.abs(this.x - this.targetX) < 8) {
            this.sorted = true;
            this.yielding = false;
            this.rotation = 0;
            this.element.classList.remove('detected', 'yielding', 'indicating-left', 'indicating-right');
            this.element.classList.add('sorted');
            this.element.querySelector('.v-tag').textContent = 'L' + (this.targetLane + 1);
            stats.sorted++;
        }

        // Passed through toll checkpoint
        if (this.y < -80) {
            this.passed = true;
            stats.passed++;
            this.element.remove();
        }

        // Apply smooth 2D transformations (position + steering rotation)
        this.element.style.left = this.x + 'px';
        this.element.style.top = this.y + 'px';
        this.element.style.transform = `rotate(${this.rotation}deg)`;
    }
}

// ---- Adaptive Demo Lane Configuration ----
function setDemoLanes(count) {
    CONFIG.roadLanes = count;

    document.querySelectorAll('[data-demo-lanes]').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.demoLanes) === count);
    });

    const headersEl = document.getElementById('demo-lane-headers');
    if (headersEl) {
        const defs = DEMO_LANE_CONFIGS[count] || DEMO_LANE_CONFIGS[4];
        headersEl.innerHTML = defs.map(d => `<div class="lane-header ${d.cls}">${d.label}</div>`).join('');
    }

    const dividersEl = document.getElementById('road-dividers');
    if (dividersEl) {
        const divs = [];
        for (let i = 1; i < count; i++) {
            const pct = (i / count) * 100;
            divs.push(`<div class="lane-divider" style="left: ${pct}%"></div>`);
        }
        dividersEl.innerHTML = divs.join('');
    }

    // Re-evaluate vehicle target lanes seamlessly
    vehicles.forEach(v => {
        if (!v.passed) {
            v.targetLane = getDemoLaneIndex(v.info.category, count);
            v.targetX = v.computeTargetX();
            if (v.sorted && Math.abs(v.x - v.targetX) >= 8) {
                v.sorted = false;
                v.element.classList.remove('sorted');
                v.element.classList.add('detected');
            }
        }
    });
}

// ---- Game Loop ----
function gameLoop() {
    vehicles.forEach(v => v.update(vehicles));
    vehicles = vehicles.filter(v => !v.passed);
    updateDemoDashboard();
    animFrameId = requestAnimationFrame(gameLoop);
}

function updateDemoDashboard() {
    document.getElementById('stat-total').textContent = stats.total;
    document.getElementById('stat-detected').textContent = stats.detected;
    document.getElementById('stat-sorted').textContent = stats.sorted;
    document.getElementById('stat-passed').textContent = stats.passed;

    document.getElementById('count-bike').textContent = classCounts.small;
    document.getElementById('count-car').textContent = classCounts.medium;
    document.getElementById('count-van').textContent = classCounts.large;
    document.getElementById('count-truck').textContent = classCounts.heavy;

    const approaching = vehicles.filter(v => v.detected && !v.passed);
    if (approaching.length === 0) {
        vehicleListEl.innerHTML = '<p class="empty-msg">No vehicles detected yet...</p>';
    } else {
        vehicleListEl.innerHTML = approaching
            .sort((a, b) => (a.eta ?? 99) - (b.eta ?? 99))
            .map(v => `
                <div class="vl-item ${v.yielding ? 'yielding' : (v.detected ? 'detected' : '')}">
                    <span class="vl-emoji">${v.info.emoji}</span>
                    <div class="vl-info">
                        <div class="vl-type">${v.info.label} #${v.id}</div>
                        <div class="vl-lane">→ Lane ${v.targetLane + 1}${v.yielding ? ' (Yielding gap)' : ''}</div>
                    </div>
                    <span class="vl-eta">${v.sorted ? '✅' : (v.yielding ? '⏸' : v.eta + 's')}</span>
                </div>
            `).join('');
    }
}

// ---- Controls ----
function addVehicle(type) {
    if (vehicles.filter(v => !v.passed).length >= CONFIG.maxVehiclesOnRoad) return;
    vehicles.push(new Vehicle(type));
}

function addRandomVehicle() {
    const type = TYPE_KEYS[Math.floor(Math.random() * TYPE_KEYS.length)];
    addVehicle(type);
}

function toggleAutoSpawn() {
    autoSpawning = !autoSpawning;
    const btn = document.getElementById('btn-auto');
    if (autoSpawning) {
        btn.textContent = '⏸ Stop';
        btn.classList.add('active');
        autoSpawnTimer = setInterval(addRandomVehicle, CONFIG.spawnInterval);
    } else {
        btn.textContent = '▶ Auto Spawn';
        btn.classList.remove('active');
        clearInterval(autoSpawnTimer);
    }
}

function updateSpeed(val) {
    CONFIG.speedMultiplier = parseInt(val);
    document.getElementById('speed-label').textContent = val + 'x';
    const scrollDur = (1.6 / Math.max(1, CONFIG.speedMultiplier)).toFixed(2) + 's';
    document.documentElement.style.setProperty('--road-scroll-dur', scrollDur);
}

function resetSimulation() {
    if (autoSpawning) toggleAutoSpawn();
    vehicles.forEach(v => v.element.remove());
    vehicles = [];
    vehicleIdCounter = 0;
    stats = { total: 0, detected: 0, sorted: 0, passed: 0 };
    classCounts = { small: 0, medium: 0, large: 0, heavy: 0 };
    updateDemoDashboard();
}

// ---- Init Demo ----
window.addEventListener('DOMContentLoaded', () => {
    setDemoLanes(4);
    updateSpeed(document.getElementById('speed-slider')?.value || 2);
    animFrameId = requestAnimationFrame(gameLoop);
    toggleAutoSpawn();

    // Respect URL hash or ?mode= param for direct Driver / Live links
    const params = new URLSearchParams(window.location.search);
    const hashMode = window.location.hash.replace('#', '').toLowerCase();
    const initialMode = params.get('mode') || (['demo', 'live', 'driver'].includes(hashMode) ? hashMode : 'demo');
    if (initialMode !== 'demo') {
        switchMode(initialMode);
    }
});

window.addEventListener('resize', () => {
    vehicles.forEach(v => {
        if (!roadEl.clientWidth) return;
        v.roadWidth = roadEl.clientWidth;
        v.roadHeight = roadEl.clientHeight;
        v.targetX = v.computeTargetX();
        v.detectionY = v.roadHeight * CONFIG.detectionLinePercent;
        v.sortedY = v.roadHeight * CONFIG.sortedZonePercent;
        if (v.sorted) {
            v.x = v.targetX;
            v.element.style.left = v.x + 'px';
        }
    });
});
