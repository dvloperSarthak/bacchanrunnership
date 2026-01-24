import { Component, ElementRef, ViewChild, signal, computed, effect, inject, HostListener, AfterViewInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GameService } from './services/game.service';
import { GeminiService } from './services/gemini.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app.component.html',
  styleUrls: []
})
export class AppComponent implements AfterViewInit {
  @ViewChild('gameCanvas') canvasRef!: ElementRef<HTMLCanvasElement>;
  
  public gameService = inject(GameService); // Made public for template access
  private geminiService = inject(GeminiService);

  // UI State Signals
  gameState = signal<'start' | 'playing' | 'gameover'>('start');
  score = this.gameService.scoreSignal;
  sessionCoins = this.gameService.coinsSignal;
  
  missionName = signal<string>('Initializing Systems...');
  missionObjective = signal<string>('Establishing uplink to command...');
  loadingMission = signal<boolean>(true);
  
  // Shop State
  shopOpen = signal<boolean>(false);
  
  // HUD Signals
  showBonus = signal<boolean>(false);
  showCheckpoint = signal<boolean>(false);

  // Computed
  isMenuVisible = computed(() => this.gameState() !== 'playing');

  constructor() {
    // Listen for game over
    effect(() => {
      if (this.gameService.gameOverSignal()) {
        this.gameState.set('gameover');
      }
    });

    // Listen for bonus collection
    effect(() => {
      const _ = this.gameService.bonusSignal(); 
      if (this.gameState() === 'playing') {
        this.showBonus.set(true);
        setTimeout(() => this.showBonus.set(false), 500);
      }
    });

    // Listen for Checkpoint
    effect(() => {
      const _ = this.gameService.checkpointSignal();
      if (this.gameState() === 'playing') {
        this.showCheckpoint.set(true);
        setTimeout(() => this.showCheckpoint.set(false), 2000);
      }
    });
  }

  async ngOnInit() {
    this.loadingMission.set(true);
    const mission = await this.geminiService.generateMissionProfile();
    this.missionName.set(mission.name);
    this.missionObjective.set(mission.objective);
    this.loadingMission.set(false);
  }

  ngAfterViewInit() {
    if (this.canvasRef) {
      this.gameService.init(this.canvasRef.nativeElement);
    }
  }

  startGame() {
    this.shopOpen.set(false);
    this.gameState.set('playing');
    this.gameService.startGame();
  }
  
  toggleShop() {
    this.shopOpen.update(v => !v);
  }
  
  buyOrEquip(shipId: string) {
    if (this.gameService.ownedShipsSignal().includes(shipId)) {
        this.gameService.equipShip(shipId);
    } else {
        this.gameService.buyShip(shipId);
    }
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyDown(event: KeyboardEvent) {
    if (this.gameState() !== 'playing') return;

    if (event.key === 'ArrowLeft' || event.key === 'a') {
      this.gameService.moveLeft();
    }
    if (event.key === 'ArrowRight' || event.key === 'd') {
      this.gameService.moveRight();
    }
  }

  @HostListener('window:touchstart', ['$event'])
  handleTouch(event: TouchEvent) {
    if (this.gameState() !== 'playing') return;
    
    // Prevent default scrolling/zooming gestures while playing
    if (event.cancelable) {
       event.preventDefault();
    }
    
    const touchX = event.touches[0].clientX;
    const width = window.innerWidth;
    
    if (touchX < width / 2) {
      this.gameService.moveLeft();
    } else {
      this.gameService.moveRight();
    }
  }
}