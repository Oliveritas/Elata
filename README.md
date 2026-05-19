# Heart Rate Racer 🏎️💓

Welcome to **Heart Rate Racer**, a high-fidelity rally racing simulation that integrates real-time rPPG (remote photoplethysmography) heart rate biometrics with a custom pseudo-3D canvas physics engine and dynamic feedback!

## 🌟 Features

*   **Real-time Biometrics:** Uses your webcam to detect your heart rate (BPM) completely touch-free using the `@elata-biosciences/rppg-web` library.
*   **Dynamic Gameplay:** Your heart rate directly impacts the racing experience. Hit the optimal BPM targets to score points across different track sectors (straightaways and bumpy sections).
*   **Immersive 3D Engine:** Features a custom track canvas and a 3D car model responding to your heart rate and racing conditions.
*   **Responsive Telemetry UI:** A Gran Turismo-style dashboard showing your current BPM, RPM, gear, score, and sector information.
*   **Cartoonish Audio Feedback:** Dynamic, synthesized "vroom" and "peeww" engine sounds that modulate their pitch and rhythm based on your real-time heart rate and acceleration.

## 🚀 Getting Started

### Prerequisites

*   Node.js (v18 or higher recommended)
*   npm

### Installation

1.  Clone the repository or navigate to the project directory:
    ```bash
    cd my-app
    ```
2.  Install the dependencies:
    ```bash
    npm install
    ```

### Running the App

Start the Vite development server:

```bash
npm run dev
```

Then, open your browser and navigate to `http://localhost:5173/`.

**Note:** You must allow camera permissions in your browser for the rPPG tracker to function and the game to start. Make sure you are in a well-lit environment for optimal heart rate detection.

## 🛠️ Technologies Used

*   [React](https://reactjs.org/)
*   [TypeScript](https://www.typescriptlang.org/)
*   [Vite](https://vitejs.dev/)
*   [Three.js](https://threejs.org/) (for 3D car rendering)
*   [Elata Biosciences rPPG Web](https://elata.bio/) (for touchless heart rate tracking)
*   Web Audio API (for dynamic engine sounds)

## 🎮 How to Play

1.  **Warmup:** Hold still and let the camera calibrate your baseline heart rate.
2.  **Grid:** The system will calculate your baseline and prepare for the race countdown.
3.  **Race:**
    *   **Bumpy Sectors:** Try to keep your heart rate calm (close to baseline).
    *   **Straightaways:** Get your heart rate up! Accelerate past the target BPM to hit top speed and score points.
4.  **Audio:** Toggle the sound on to hear the cartoonish engine revving up as you accelerate and sputtering down when decelerating.

Enjoy the race and keep your heart pumping!
