// Entry point. Boots the Game.

import './style.css';
import { Game } from './game.js';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const loader = document.getElementById('loader');

const game = new Game(canvas);
game.boot().then(() => {
  if (loader) loader.style.display = 'none';
});

// Expose for the verification harness
(window as any).__game = game;
