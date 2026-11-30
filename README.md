# 🚗 SmartLane — GPS-Based Vehicle Lane Alignment System

SmartLane is a lightweight, real-time web application that helps vehicles align into matching road lanes **30 seconds before reaching a checkpoint, toll booth, or intersection**, reducing bottleneck congestion and unsafe last-second lane cutting.

Everything runs from a **single unified web app** with three instant tabs:
1. **🎮 Demo Mode** — Interactive traffic physics simulation demonstrating GPS detection, adaptive lane grouping, and anti-overtake merging.
2. **📡 Live Traffic Map** — Checkpoint controller dashboard with Leaflet map, GPS zone placement, real-time vehicle tracking, and road lane configuration.
3. **🚗 Driver View** — Mobile-friendly driver HUD showing clear lane instructions (`DRIVE IN LANE X`), live lane traffic bars, custom Indian vehicle selection, checkpoint proximity alerts, and nearby vehicle radar.

---

## ✨ Key Features

### 1. Adaptive Lane Grouping (2, 3, or 4 Lanes)
Real roads do not always have 4 lanes. Both **Demo Mode** and **Live / Driver View** dynamically group vehicles by size and speed class depending on the physical road configuration:

| Road Width | Lane 1 | Lane 2 | Lane 3 | Lane 4 |
| :--- | :--- | :--- | :--- | :--- |
| **4 Lanes** | 🟢 Small (`🚲 🛴 🏍️ 🛵`) | 🔵 Medium (`🛺 🔋 🚗 🚕 🚙`) | 🟠 Large (`🚐 🚌 🚑 🛻`) | 🔴 Heavy (`🚌 🚛 🚜 🛢️`) |
| **3 Lanes** | 🟢 Small (`🚲 🛴 🏍️ 🛵`) | 🔵 Medium (`🛺 🔋 🚗 🚕 🚙`) | 🔴 Large & Heavy (`🚐 🚑 🛻 🚌 🚛 🚜`) | — |
| **2 Lanes** | 🔵 Light & Fast (Small + Medium) | 🔴 Large & Heavy (Large + Heavy) | — | — |

When a checkpoint controller sets the lane count on the **Live Traffic Map**, all connected drivers automatically update to that lane grouping.

---

### 2. Anti-Overtake & Gap-Acceptance Merging (Demo Simulation)
Vehicles never jump blindly across multiple lanes or cut off neighboring traffic:
- **Step-by-Step Transition:** Vehicles shift **one adjacent lane at a time** (e.g., Lane 1 → Lane 2 → Lane 3 → Lane 4).
- **Blind-Spot & Gap Check:** Before entering an adjacent lane, each vehicle checks vertical clearance ahead and behind.
- **Yield Behind (No Overtakes):** If a gap is blocked by an adjacent vehicle, the merging vehicle gently decelerates (`⏸` yielding indicator) to merge **behind** the lead vehicle rather than accelerating to overtake.
- **Anti-Collision & Class Speeds:** Vehicles maintain safe following distance behind slower lead vehicles, with distinct speed factors across bicycles, scooters, cars, ambulances, buses, trucks, and tractors.

---

### 3. Indian Vehicle Registry & Custom Vehicle Support
The **Driver View** includes **18 preset vehicle types** across 4 size classes plus custom entry:
- **Small:** Bicycle, E-Scooter, Motorcycle, Scooty/Moped
- **Medium:** Auto Rickshaw, E-Rickshaw, Car, Taxi/Cab, SUV/Jeep
- **Large:** Van/Tempo, Mini Bus, Ambulance, Pickup Truck
- **Heavy:** Bus, Truck/Lorry, Tractor, Tanker, Trailer/18-Wheeler
- **Custom Vehicles:** Drivers can add any custom vehicle (e.g., *JCB*, *Crane*, *Bullock Cart*) and assign its size class (`Small` / `Medium` / `Large` / `Heavy`). Custom metadata syncs to the controller map and other drivers.

---

### 4. Dual-Backend Real-Time Sync (Local & Serverless)
SmartLane automatically detects the hosting environment:
- **Local Development (`Socket.io`):** When running `node server.js`, dashboards and drivers sync over WebSockets (`Express` + `Socket.io`) with automatic local Wi-Fi IP discovery.
- **Cloud / Static Hosting (`Firebase` + `Vercel`):** When deployed statically on Vercel (where persistent WebSockets are unavailable), the app gracefully skips `/socket.io/socket.io.js` and syncs real-time GPS positions and checkpoint zones via **Firebase Realtime Database** (`onDisconnect().remove()` cleans up disconnected drivers automatically).

---

## 📁 Project Structure

```text
SmartLane/
├── index.html           # Unified single-page app (Demo Mode, Live Traffic Map, Driver View)
├── style.css            # Core layout, dark theme, road simulation, and responsive dashboard styles
├── driver-hub.css       # Driver View cards, vehicle selector grid, alerts, and radar roster styles
├── script.js            # Mode switching, URL routing (#driver / #live), and Demo Mode simulation
├── live.js              # Live Traffic Map controller, Leaflet map, zone management, Firebase/Socket sync
├── driver-hub.js        # Driver View HUD, Indian vehicle registry, GPS sharing, radar, lane traffic bars
├── driver.html          # Standalone driver navigation fallback route (/driver)
├── server.js            # Express + Socket.io backend for local & LAN testing
├── firebase-config.js   # Firebase Realtime Database client configuration
├── vercel.json          # Static deployment and routing configuration for Vercel
└── package.json         # Node dependencies (express, socket.io)
```

---

## 🛠️ Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **Maps:** [Leaflet.js](https://leafletjs.com/) + OpenStreetMap tiles (CSS-inverted dark theme)
- **Geolocation:** Browser `navigator.geolocation.watchPosition` API + Haversine distance calculation
- **Real-Time Sync:**
  - Local / LAN: `Node.js`, `Express`, `Socket.io`
  - Production / Static: `Firebase Realtime Database` (compat SDK v10)
- **Deployment:** `Vercel` (`@vercel/static`)

---

## 🚀 Getting Started

### Option 1: Run Locally with Node.js (Socket.io)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the server:**
   ```bash
   npm start
   ```

3. **Open the app:**
   - Main App (all 3 tabs): `http://localhost:3000`
   - Direct Driver View link: `http://localhost:3000/#driver`
   - On mobile devices connected to the same Wi-Fi, open the local IP URL printed in your terminal (e.g., `http://<your-local-ip>:3000/#driver`).

> **Note:** Modern browsers require **HTTPS** (or `localhost`) to grant GPS location permissions on mobile devices. For multi-device real GPS testing over mobile data or external Wi-Fi, use the Vercel HTTPS deployment.

---

### Option 2: Deploy Statically (Vercel + Firebase)

1. Create a project in [Firebase Console](https://console.firebase.google.com/) and enable **Realtime Database**.
2. Add your Firebase Web App credentials in `firebase-config.js`.
3. Deploy the repository to **Vercel** (configured via `vercel.json` using `@vercel/static`).
4. Open the single deployed URL on desktop (**📡 Live Traffic Map** to place a checkpoint zone) and on smartphones (**🚗 Driver View** via `#driver` to share live GPS).

---

## 🚦 How to Use

1. **Test the Concept (Demo Mode):**
   - Watch vehicles spawn, cross the `📡 GPS DETECTION LINE — 30 SEC`, blink turn signals, yield for safe gaps without overtaking, and sort into lanes.
   - Switch between **4**, **3**, and **2 Lanes** in the Controls panel to see adaptive lane grouping in action.

2. **Run a Live Checkpoint (Live Traffic Map):**
   - Switch to **📡 Live Traffic Map**.
   - Click anywhere on the map to drop the **Checkpoint Zone** (`🏁`), then adjust **Lanes (4 / 3 / 2)** and **Radius (100m – 1000m)**.
   - Click **📋 Copy Driver Link** and share the single URL (`/#driver`) with drivers.

3. **Drive on the Road (Driver View):**
   - Open the link on a phone (or switch to **🚗 Driver View**).
   - Enter your name/registration number and select your vehicle (or add a custom one).
   - View the **DRIVE IN LANE X** banner and **Live Lane Traffic** bars immediately, then tap **Drive** to stream live GPS and receive checkpoint proximity alerts.
