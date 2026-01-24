import { Injectable, signal, WritableSignal } from '@angular/core';
import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  decay: number;
  initialScale: number;
  pulsate: boolean;
  randomOffset: number;
}

export interface ShipConfig {
  id: string;
  name: string;
  cost: number;
  description: string;
  color: string; // Hex string for UI
}

@Injectable({
  providedIn: 'root'
})
export class GameService {
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  
  // Game Objects
  private player!: THREE.Group;
  private obstacles: THREE.Group[] = [];
  private collectibles: THREE.Group[] = [];
  private checkpoints: THREE.Group[] = [];
  private scenery: THREE.Mesh[] = [];
  private speedLines: THREE.Mesh[] = [];
  
  // Particles
  private particles: Particle[] = [];
  private starSystem!: THREE.Points;
  private starGeo!: THREE.BufferGeometry;
  
  private animationId: number = 0;
  private isGameActive = false;
  private isRendering = false;
  
  // Game Configuration
  private readonly laneWidth = 3;
  private readonly baseSpeed = 0.6;
  private speedMultiplier = 1.0;
  private playerLane = 0; 
  private frameCount = 0;
  private score = 0;
  private lastCheckpointScore = 0;

  // Session State
  private sessionCoins = 0;

  // Signals
  public scoreSignal: WritableSignal<number> = signal(0);
  public coinsSignal: WritableSignal<number> = signal(0); // Session coins
  public totalCoinsSignal: WritableSignal<number> = signal(0); // Persistent coins
  public gameOverSignal: WritableSignal<boolean> = signal(false);
  public bonusSignal: WritableSignal<number> = signal(0);
  public checkpointSignal: WritableSignal<number> = signal(0);
  
  // Shop State
  public ownedShipsSignal: WritableSignal<string[]> = signal(['interceptor']);
  public equippedShipSignal: WritableSignal<string> = signal('interceptor');

  public readonly availableShips: ShipConfig[] = [
    { id: 'interceptor', name: 'Interceptor', cost: 0, description: 'Balanced void runner. Reliable and agile.', color: '#00ddee' },
    { id: 'vanguard', name: 'Vanguard', cost: 150, description: 'Heavy plating with reinforced engines.', color: '#ff0044' },
    { id: 'phantom', name: 'Void Phantom', cost: 300, description: 'Aerodynamic stealth prototype.', color: '#aa00ff' }
  ];

  constructor() {
    this.loadData();
  }

  // --- Persistence ---

  private loadData() {
    const data = localStorage.getItem('neon_void_save');
    if (data) {
      const parsed = JSON.parse(data);
      this.totalCoinsSignal.set(parsed.totalCoins || 0);
      this.ownedShipsSignal.set(parsed.ownedShips || ['interceptor']);
      this.equippedShipSignal.set(parsed.equippedShip || 'interceptor');
    }
  }

  private saveData() {
    const data = {
      totalCoins: this.totalCoinsSignal(),
      ownedShips: this.ownedShipsSignal(),
      equippedShip: this.equippedShipSignal()
    };
    localStorage.setItem('neon_void_save', JSON.stringify(data));
  }

  buyShip(shipId: string) {
    const ship = this.availableShips.find(s => s.id === shipId);
    if (!ship) return;
    
    if (this.totalCoinsSignal() >= ship.cost && !this.ownedShipsSignal().includes(shipId)) {
      this.totalCoinsSignal.update(c => c - ship.cost);
      this.ownedShipsSignal.update(o => [...o, shipId]);
      this.equipShip(shipId); // Auto equip on buy
      this.saveData();
    }
  }

  equipShip(shipId: string) {
    if (this.ownedShipsSignal().includes(shipId)) {
      this.equippedShipSignal.set(shipId);
      this.saveData();
      // If scene exists, recreate player immediately to show in background
      if (this.scene) {
        this.scene.remove(this.player);
        this.createPlayer();
      }
    }
  }

  // --- Init ---

  init(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020205);
    this.scene.fog = new THREE.FogExp2(0x020205, 0.02);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 200);
    // Initial position set by updateCameraForAspectRatio

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.2);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xaa00ff, 2.0);
    dirLight.position.set(10, 20, 5);
    dirLight.castShadow = true;
    this.scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x0088ff, 1.0);
    fillLight.position.set(-5, 0, 10);
    this.scene.add(fillLight);

    const gridHelper = new THREE.GridHelper(200, 40, 0xff00ff, 0x111122);
    gridHelper.position.y = -1;
    this.scene.add(gridHelper);

    this.createPlayer();
    this.createBackgroundScenery();
    this.createSpeedLines();
    this.createStarfield();

    window.addEventListener('resize', () => this.onWindowResize());
    
    this.updateCameraForAspectRatio(); // Set initial camera pos based on device aspect ratio
    this.startRenderLoop();
  }

  // --- Player Models ---

  private createPlayer() {
    this.player = new THREE.Group();
    const shipType = this.equippedShipSignal();

    if (shipType === 'vanguard') {
      this.buildVanguard();
    } else if (shipType === 'phantom') {
      this.buildPhantom();
    } else {
      this.buildInterceptor();
    }

    this.scene.add(this.player);
  }

  private buildInterceptor() {
    // Original Blue Ship
    const bodyGeo = new THREE.ConeGeometry(0.5, 3.5, 6);
    const bodyMat = new THREE.MeshStandardMaterial({ 
      color: 0x00ddee, roughness: 0.2, metalness: 0.9, emissive: 0x004455, emissiveIntensity: 0.5, flatShading: true 
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.rotation.x = -Math.PI / 2;
    this.player.add(body);

    const cockpit = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.25, 0.8, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0xffaa00, emissive: 0xff6600, emissiveIntensity: 1.0 })
    );
    cockpit.rotation.x = -Math.PI / 2;
    cockpit.position.set(0, 0.35, -0.2);
    this.player.add(cockpit);

    this.addEngine(-0.8, 0x00ffff);
    this.addEngine(0.8, 0x00ffff);

    const wingGeo = new THREE.BoxGeometry(1.8, 0.1, 1.2);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x0055aa, metalness: 0.8 });
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(-1.1, 0, 1.0);
    leftWing.rotation.set(0, 0.4, 0.1);
    this.player.add(leftWing);
    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(1.1, 0, 1.0);
    rightWing.rotation.set(0, -0.4, -0.1);
    this.player.add(rightWing);
  }

  private buildVanguard() {
    // Heavy Red Ship
    const bodyGeo = new THREE.BoxGeometry(1, 1, 4);
    const bodyMat = new THREE.MeshStandardMaterial({ 
      color: 0xff0044, roughness: 0.4, metalness: 0.6, emissive: 0x550000, emissiveIntensity: 0.5 
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    this.player.add(body);

    // Aggressive Cockpit
    const cockpit = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.4, 1.5),
      new THREE.MeshStandardMaterial({ color: 0x000000, metalness: 1, roughness: 0.1 })
    );
    cockpit.position.set(0, 0.6, -0.5);
    this.player.add(cockpit);

    // Double Engines per side
    this.addEngine(-1.2, 0xffaa00);
    this.addEngine(1.2, 0xffaa00);

    // Angled Wings
    const wingGeo = new THREE.BoxGeometry(1.5, 0.2, 2);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xaa0022 });
    const lw = new THREE.Mesh(wingGeo, wingMat);
    lw.position.set(-1.5, 0, 1);
    lw.rotation.z = -0.2;
    this.player.add(lw);
    const rw = new THREE.Mesh(wingGeo, wingMat);
    rw.position.set(1.5, 0, 1);
    rw.rotation.z = 0.2;
    this.player.add(rw);
  }

  private buildPhantom() {
    // Stealth Purple Ship
    const bodyGeo = new THREE.TetrahedronGeometry(1.5, 0);
    const bodyMat = new THREE.MeshStandardMaterial({ 
      color: 0x330066, roughness: 0.1, metalness: 1.0, emissive: 0x220044 
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.scale.set(1, 0.5, 2.5);
    body.rotation.x = -Math.PI / 8;
    this.player.add(body);

    // Glowing strips
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 3),
      new THREE.MeshBasicMaterial({ color: 0xaa00ff })
    );
    strip.position.set(0, 0.5, 0);
    this.player.add(strip);

    // Internal Engines
    this.addEngine(-0.6, 0xff00ff);
    this.addEngine(0.6, 0xff00ff);
    
    // Reverse Wings
    const wingGeo = new THREE.BoxGeometry(2, 0.1, 1);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x220033, metalness: 1 });
    const lw = new THREE.Mesh(wingGeo, wingMat);
    lw.position.set(-1.5, 0, 0.5);
    lw.rotation.y = -0.5;
    this.player.add(lw);
    const rw = new THREE.Mesh(wingGeo, wingMat);
    rw.position.set(1.5, 0, 0.5);
    rw.rotation.y = 0.5;
    this.player.add(rw);
  }

  private addEngine(x: number, glowColor: number) {
    const engineGeo = new THREE.BoxGeometry(0.4, 0.4, 2);
    const engineMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
    const mesh = new THREE.Mesh(engineGeo, engineMat);
    mesh.position.set(x, 0, 1.0);
    this.player.add(mesh);

    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.35),
      new THREE.MeshBasicMaterial({ color: glowColor, side: THREE.DoubleSide })
    );
    glow.position.set(x, 0, 2.01);
    this.player.add(glow);
  }

  // --- Environment & Objects ---

  private createStarfield() {
    this.starGeo = new THREE.BufferGeometry();
    const count = 2000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for(let i=0; i<count; i++) {
      positions[i*3] = (Math.random() - 0.5) * 200;
      positions[i*3+1] = (Math.random() - 0.5) * 100 + 20;
      positions[i*3+2] = -Math.random() * 200;
      const col = new THREE.Color().setHSL(Math.random(), 0.8, 0.9); 
      colors[i*3] = col.r; colors[i*3+1] = col.g; colors[i*3+2] = col.b;
    }
    this.starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const starMat = new THREE.PointsMaterial({ size: 0.5, vertexColors: true, transparent: true, opacity: 0.9, sizeAttenuation: true });
    this.starSystem = new THREE.Points(this.starGeo, starMat);
    this.scene.add(this.starSystem);
  }

  private createBackgroundScenery() {
    const geometries = [new THREE.IcosahedronGeometry(1, 0), new THREE.TorusGeometry(2, 0.2, 8, 20), new THREE.OctahedronGeometry(2)];
    for (let i = 0; i < 40; i++) {
      const geo = geometries[Math.floor(Math.random() * geometries.length)];
      const mat = new THREE.MeshBasicMaterial({ color: 0x666677, wireframe: true, transparent: true, opacity: 0.1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((Math.random() - 0.5) * 120, (Math.random() - 0.5) * 60 + 20, -Math.random() * 150);
      const scale = Math.random() * 5 + 2;
      mesh.scale.set(scale, scale, scale);
      this.scenery.push(mesh);
      this.scene.add(mesh);
    }
  }

  private createSpeedLines() {
    const geo = new THREE.PlaneGeometry(0.2, 20);
    const mat = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.15, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    for(let i=0; i<20; i++) {
      const line = new THREE.Mesh(geo, mat);
      line.rotation.x = -Math.PI / 2;
      line.position.set((Math.random() - 0.5) * 40, -1.2, -Math.random() * 60);
      this.speedLines.push(line);
      this.scene.add(line);
    }
  }

  // --- Game Control ---

  startGame() {
    this.resetGame();
    this.isGameActive = true;
    this.gameOverSignal.set(false);
  }

  private startRenderLoop() {
    if (this.isRendering) return;
    this.isRendering = true;
    this.animate();
  }

  private resetGame() {
    this.score = 0;
    this.sessionCoins = 0;
    this.coinsSignal.set(0);
    this.lastCheckpointScore = 0;
    this.scoreSignal.set(0);
    this.playerLane = 0;
    this.speedMultiplier = 1.0;
    this.player.position.set(0, 0, 0);
    this.player.rotation.set(0, 0, 0);
    
    [...this.obstacles, ...this.collectibles, ...this.checkpoints].forEach(obj => this.scene.remove(obj));
    this.obstacles = [];
    this.collectibles = [];
    this.checkpoints = [];
    
    this.particles.forEach(p => this.scene.remove(p.mesh));
    this.particles = [];
  }

  moveLeft() { if (this.isGameActive && this.playerLane > -1) this.playerLane--; }
  moveRight() { if (this.isGameActive && this.playerLane < 1) this.playerLane++; }

  // --- Main Loop ---

  private animate = () => {
    this.animationId = requestAnimationFrame(this.animate);
    this.frameCount++;
    const currentSpeed = this.isGameActive ? this.baseSpeed * this.speedMultiplier : 0.2;

    this.updateParticles();
    this.updateEnvironment(currentSpeed);
    
    if (this.isGameActive) {
      this.updatePlayer();
      this.updateGameLogic(currentSpeed);
      this.spawnEngineTrail();
    } else {
        // Idle animation for menu
        this.player.rotation.z = Math.sin(this.frameCount * 0.02) * 0.1;
        this.player.position.y = Math.sin(this.frameCount * 0.05) * 0.2;
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updatePlayer() {
    const targetX = this.playerLane * this.laneWidth;
    this.player.position.x += (targetX - this.player.position.x) * 0.15;
    const tilt = (this.player.position.x - targetX);
    this.player.rotation.z = tilt * 0.4;
    this.player.rotation.y = -tilt * 0.1;
    this.player.position.y = Math.sin(this.frameCount * 0.1) * 0.1;
  }

  private updateGameLogic(speed: number) {
    if (this.frameCount % 35 === 0) this.spawnGameEntity();
    if (this.score - this.lastCheckpointScore > 1000) {
      this.spawnCheckpoint();
      this.lastCheckpointScore = this.score;
    }
    this.score += speed;
    this.speedMultiplier = 1.0 + (this.score / 8000); 
    if (this.frameCount % 10 === 0) this.scoreSignal.set(Math.floor(this.score));

    this.updateObstacles(speed);
    this.updateCollectibles(speed);
    this.updateCheckpoints(speed);
  }

  // --- Particles ---

  private spawnEngineTrail() {
    if (this.frameCount % 3 !== 0) return;
    const color = this.equippedShipSignal() === 'vanguard' ? 0xffaa00 : (this.equippedShipSignal() === 'phantom' ? 0xff00ff : 0x00ffff);
    const offsets = [new THREE.Vector3(-0.8, 0, 1.2), new THREE.Vector3(0.8, 0, 1.2)]; // Approximate for all ships for simplicity
    if (this.equippedShipSignal() === 'vanguard') {
         offsets.push(new THREE.Vector3(-1.2, 0, 1.2), new THREE.Vector3(1.2, 0, 1.2));
    }

    offsets.forEach(offset => {
      const worldPos = offset.clone().applyEuler(this.player.rotation).add(this.player.position);
      this.createParticle(worldPos, new THREE.Color(color), 0.3, false, true);
    });
  }

  private spawnSparkBlast(pos: THREE.Vector3) {
    const colors = [0xffffff, 0xffff00, 0xffaa00];
    for(let i=0; i<15; i++) {
      const col = new THREE.Color(colors[Math.floor(Math.random() * colors.length)]);
      const size = 0.1 + Math.random() * 0.1;
      const velocity = new THREE.Vector3((Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, Math.random() * 2 + 0.5);
      this.createParticle(pos, col, size, true, false, velocity);
    }
  }

  private createParticle(pos: THREE.Vector3, color: THREE.Color, size: number, isSpark = false, pulsate = false, customVelocity?: THREE.Vector3) {
    const geo = new THREE.BoxGeometry(size, size, size);
    const mat = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: isSpark ? 1.0 : 0.8, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, 0);
    let velocity = customVelocity ? customVelocity : new THREE.Vector3(0, 0, this.baseSpeed * 0.8);
    if (!customVelocity && !isSpark) { velocity.x = (Math.random() - 0.5) * 0.1; velocity.y = (Math.random() - 0.5) * 0.1; }
    this.scene.add(mesh);
    this.particles.push({ mesh, velocity, life: 1.0, decay: isSpark ? 0.04 + Math.random()*0.04 : 0.03, initialScale: size, pulsate, randomOffset: Math.random() * 10 });
  }

  private updateParticles() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= p.decay;
      p.mesh.position.add(p.velocity);
      p.mesh.rotation.x += 0.2; p.mesh.rotation.z += 0.2;
      const pulse = p.pulsate ? 1 + Math.sin(p.life * 10 + p.randomOffset) * 0.3 : 1;
      p.mesh.scale.setScalar(p.life * p.initialScale * pulse);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = p.life;
      if (p.life <= 0) { this.scene.remove(p.mesh); this.particles.splice(i, 1); }
    }
  }

  // --- Entities ---

  private spawnGameEntity() {
    const r = Math.random();
    if (r > 0.85) this.spawnCollectible();
    else this.spawnObstacle();
  }

  private spawnCheckpoint() {
    const group = new THREE.Group();
    const pillarGeo = new THREE.BoxGeometry(1, 10, 1);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x00ff00, emissive: 0x00ff00, emissiveIntensity: 1 });
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat); leftPillar.position.set(-5, 5, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat); rightPillar.position.set(5, 5, 0);
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(12, 1, 1), pillarMat); topBar.position.set(0, 10, 0);
    const field = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    field.position.set(0, 5, 0);
    group.add(leftPillar, rightPillar, topBar, field);
    group.position.set(0, -1, -150);
    this.checkpoints.push(group);
    this.scene.add(group);
  }

  private spawnObstacle() {
    const lanes = [-1, 0, 1];
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    const type = Math.floor(Math.random() * 3);
    const group = new THREE.Group();
    group.userData = { type: type };

    if (type === 0) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ color: 0x00ffff, emissive: 0x0044aa, emissiveIntensity: 0.8, metalness: 0.8 }));
      const core = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0x0000ff, emissive: 0x0000ff, emissiveIntensity: 2 }));
      group.add(frame); group.add(core);
    } else if (type === 1) {
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), new THREE.MeshStandardMaterial({ color: 0xff4400, emissive: 0x661100, emissiveIntensity: 0.5, metalness: 0.9 }));
      group.add(core);
      const spikeGeo = new THREE.ConeGeometry(0.15, 1.6, 6);
      const spikeMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 1.5 });
      [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]].forEach(pos => {
        const spike = new THREE.Mesh(spikeGeo, spikeMat);
        spike.position.set(pos[0]*0.8, pos[1]*0.8, pos[2]*0.8);
        spike.lookAt(pos[0]*2, pos[1]*2, pos[2]*2);
        spike.rotateX(Math.PI/2);
        group.add(spike);
      });
    } else {
      const segMat = new THREE.MeshStandardMaterial({ color: 0xcc00ff, emissive: 0x4400aa, emissiveIntensity: 1 });
      const segGeo = new THREE.BoxGeometry(1.2, 1.2, 1.2);
      for(let i=0; i<3; i++) {
        const seg = new THREE.Mesh(segGeo, segMat);
        seg.position.y = i * 1.3 - 0.5;
        seg.userData = { rotSpeedY: (i % 2 === 0 ? 0.02 : -0.02) };
        group.add(seg);
      }
      group.position.y = 1.0;
    }
    group.position.set(lane * this.laneWidth, 0, -80);
    this.obstacles.push(group);
    this.scene.add(group);
  }

  private spawnCollectible() {
    const lanes = [-1, 0, 1];
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    const group = new THREE.Group();

    // COIN Visuals
    const coinGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.1, 16);
    const coinMat = new THREE.MeshStandardMaterial({ 
      color: 0xffd700, 
      metalness: 1.0, 
      roughness: 0.3, 
      emissive: 0xffaa00, 
      emissiveIntensity: 0.5 
    });
    const coin = new THREE.Mesh(coinGeo, coinMat);
    coin.rotation.x = Math.PI / 2; // Face camera
    group.add(coin);
    
    group.position.set(lane * this.laneWidth, 0.5, -80);
    this.collectibles.push(group);
    this.scene.add(group);
  }

  private updateObstacles(speed: number) {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.position.z += speed;
      if (obs.userData['type'] === 1) { obs.rotation.x += 0.02; obs.rotation.y += 0.03; } 
      else if (obs.userData['type'] === 2) { obs.children.forEach(child => { if (child.userData['rotSpeedY']) child.rotation.y += child.userData['rotSpeedY']; }); }

      if (Math.abs(obs.position.z) < 1.0 && Math.abs(obs.position.x - this.player.position.x) < 1.0) { this.handleCrash(); }
      if (obs.position.z > 8) { this.scene.remove(obs); this.obstacles.splice(i, 1); }
    }
  }

  private updateCollectibles(speed: number) {
    for (let i = this.collectibles.length - 1; i >= 0; i--) {
      const item = this.collectibles[i];
      item.position.z += speed;
      item.children[0].rotation.z += 0.05; // Spin coin on Z axis relative to its facing

      if (Math.abs(item.position.z) < 1.0 && Math.abs(item.position.x - this.player.position.x) < 1.0) {
        this.collectBonus(item, i);
      } else if (item.position.z > 8) {
        this.scene.remove(item);
        this.collectibles.splice(i, 1);
      }
    }
  }

  private updateCheckpoints(speed: number) {
    for (let i = this.checkpoints.length - 1; i >= 0; i--) {
      const cp = this.checkpoints[i];
      cp.position.z += speed;
      if (cp.position.z > this.player.position.z && !cp.userData['passed']) {
        cp.userData['passed'] = true;
        this.checkpointSignal.set(Date.now());
        this.score += 2000;
        this.createParticle(cp.position.clone().add(new THREE.Vector3(0, 5, 0)), new THREE.Color(0x00ff00), 5, false, true);
      }
      if (cp.position.z > 20) { this.scene.remove(cp); this.checkpoints.splice(i, 1); }
    }
  }

  private updateEnvironment(speed: number) {
    const positions = this.starGeo.attributes['position'].array as Float32Array;
    for(let i=0; i < positions.length; i+=3) {
      positions[i+2] += speed * 0.8; 
      if(positions[i+2] > 10) positions[i+2] = -200;
    }
    this.starGeo.attributes['position'].needsUpdate = true;
    this.scenery.forEach(mesh => {
      mesh.position.z += speed * 0.5;
      mesh.rotation.x += 0.002; mesh.rotation.y += 0.002;
      if (mesh.position.z > 20) { mesh.position.z = -150; mesh.position.x = (Math.random() - 0.5) * 120; }
    });
    this.speedLines.forEach(line => {
      line.position.z += speed * 2;
      if (line.position.z > 10) { line.position.z = -80; line.position.x = (Math.random() - 0.5) * 40; }
    });
  }

  private collectBonus(item: THREE.Group, index: number) {
    this.score += 200;
    this.sessionCoins += 10;
    this.coinsSignal.set(this.sessionCoins);
    
    // Add to persistent storage immediately
    this.totalCoinsSignal.update(t => t + 10);
    this.saveData();

    this.bonusSignal.set(Date.now());
    this.spawnSparkBlast(item.position.clone());
    this.scene.remove(item);
    this.collectibles.splice(index, 1);
  }

  private handleCrash() {
    this.isGameActive = false;
    this.gameOverSignal.set(true);
    for(let i=0; i<3; i++) { this.spawnSparkBlast(this.player.position.clone()); }
    this.createParticle(this.player.position.clone(), new THREE.Color(0xff0000), 2, false, true);
  }

  private onWindowResize() {
    this.updateCameraForAspectRatio();
  }

  private updateCameraForAspectRatio() {
    if (this.camera && this.renderer) {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const aspect = width / height;

      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);

      // Mobile Portrait Mode Adjustment
      // If the screen is taller than it is wide (portrait), we move the camera back and up
      // to ensure the player can see the side lanes.
      if (aspect < 1.0) {
        this.camera.position.set(0, 6, 14); 
      } else {
        this.camera.position.set(0, 4, 9);
      }
      this.camera.lookAt(0, 0, -5);
    }
  }
}