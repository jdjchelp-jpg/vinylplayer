import { VinylPlayer } from './services/VinylPlayer.js';

// Инициализируем плеер
document.addEventListener("DOMContentLoaded", () => { window.__player = new VinylPlayer(); });

function displayLocalTime() {
    const now = new Date();
    const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    document.getElementById('clock').innerText = timeString;
}

// Update the time every second
setInterval(displayLocalTime, 1000);

// Run the function once when the page loads
displayLocalTime();



