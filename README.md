# Consonance Lab

**Consonance Lab** is an interactive web application that explores beat frequencies and consonance/dissonance between two frequencies. Built with React and TypeScript, it provides real-time audio synthesis and visualization of musical intervals.

## Features

- **Dual Tone Generation**: Create two tones with adjustable base frequency and swept frequency
- **Beat Frequency Analysis**: Real-time calculation and display of beat frequencies between tones
- **Interactive Envelope Visualization**: See the amplitude envelope of combined tones
- **Sensory Dissonance Curves**: Sethares-style dissonance analysis with visual graphs
- **Full-Octave Mapping**: Complete 0-1200 cent dissonance map with classic interval markers
- **Flexible Timbre Options**: Choose between pure sine waves or harmonic timbres
- **12-TET Snapping**: Optional snapping to equal temperament intervals
- **Real-time Audio**: Web Audio API integration for immediate sound generation

## What is Consonance/Dissonance?

**Consonance** refers to the pleasant, stable sound quality when two or more frequencies are played together. **Dissonance** describes the tense, unstable quality. This application helps you:

- Hear the difference between consonant and dissonant intervals
- Visualize how beat frequencies create these effects
- Understand the mathematical relationships between musical intervals
- Explore the physics of sound and human auditory perception

## Quick Start with Docker

### Prerequisites
- Docker and Docker Compose installed on your system

### Running the Application

1. **Clone and navigate to the project directory:**
   ```bash
   cd consonance-lab
   ```

2. **Build and run with Docker Compose:**
   ```bash
   docker-compose up --build
   ```

3. **Open your browser and navigate to:**
   ```
   http://localhost:4000
   ```

4. **Stop the application:**
   ```bash
   docker-compose down
   ```

### Alternative Docker Commands

**Build the image manually:**
```bash
docker build -t consonance-lab .
```

**Run the container:**
```bash
docker run -p 3000:80 consonance-lab
```

## Development Setup

If you prefer to run the application locally without Docker:

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start development server:**
   ```bash
   npm run dev
   ```

3. **Build for production:**
   ```bash
   npm run build
   ```

## How to Use

1. **Start Audio**: Click the "Play" button to begin generating tones
2. **Base Note**: Select a base note (C, C#, D, etc.) and octave
3. **Swept Frequency**: Use the slider to adjust the second tone's frequency
4. **Timbre Selection**: Choose between pure sine waves or harmonic timbres
5. **Visualization**: Observe the envelope, dissonance curves, and octave map
6. **12-TET Snapping**: Enable to snap to equal temperament intervals

## Technical Details

- **Frontend**: React 18 with TypeScript
- **Build Tool**: Vite for fast development and optimized builds
- **Styling**: Tailwind CSS for responsive design
- **Audio**: Web Audio API for real-time synthesis
- **Container**: Multi-stage Docker build with nginx server
- **Port**: Runs on port 4000 by default

## Audio Features

- **Beat Frequency Calculation**: Δf = |f₂ - f₁|
- **Envelope Visualization**: E(t) = √(A₁² + A₂² + 2A₁A₂ cos(2πΔf t))
- **Dissonance Analysis**: Sethares algorithm for sensory dissonance
- **Harmonic Timbre**: 1/n rolloff partials for rich harmonic content

## Mathematical Concepts

- **Cents**: Musical interval measurement (1200 cents = 1 octave)
- **Frequency Ratios**: Simple ratios create consonance (e.g., 3:2 = perfect fifth)
- **Critical Bandwidth**: Human auditory system frequency resolution
- **Roughness Model**: Mathematical model of dissonance perception

## Browser Compatibility

- Modern browsers with Web Audio API support
- Chrome, Firefox, Safari, Edge (latest versions)
- Requires user interaction to start audio context

## Contributing

This is an educational project exploring the intersection of music theory, physics, and human perception. Feel free to experiment with the code and contribute improvements.

## License

MIT License - see LICENSE file for details.

---

**Consonance Lab** - Exploring the physics and perception of musical harmony through interactive audio visualization.
