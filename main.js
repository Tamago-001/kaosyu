import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3";

// === 状態管理 ===
let gameState = {
  mode: null,
  score: 0,
  life: 3,
  isPlaying: false,
  beamCooldown: 0
};
let faceLandmarker;
let videoStream;
let enemyTextureUrl;

// === DOM要素 ===
const bgCamera = document.getElementById('bg-camera');
const captureVideo = document.getElementById('capture-video');
const captureBtn = document.getElementById('capture-btn');
const uiSetup = document.getElementById('setup-screen');
const modeSelection = document.getElementById('mode-selection');
const uiHud = document.getElementById('hud-screen');
const uiResult = document.getElementById('result-screen');
const scoreDisplay = document.getElementById('score-display');
const lifeDisplay = document.getElementById('life-display');
const beamCharge = document.getElementById('beam-charge');
const gameEntities = document.getElementById('game-entities');
const sceneEl = document.querySelector('a-scene');

// === 初期化処理 ===
async function init() {
  await setupCamera();
  await setupMediaPipe();
  
  // キャプチャボタンのイベント
  captureBtn.addEventListener('click', captureFace);

  // モード選択ボタンのイベント
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', (e) => startGame(e.target.dataset.mode));
  });

  // リトライボタン
  document.getElementById('retry-btn').addEventListener('click', () => location.reload());

  // 画面タップで通常射撃
  window.addEventListener('touchstart', (e) => {
    if (gameState.isPlaying) shootBullet('normal');
  });
}

// === カメラセットアップ ===
async function setupCamera() {
  try {
    videoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    // キャプチャ用と背景用の両方にストリームをセット
    captureVideo.srcObject = videoStream;
    bgCamera.srcObject = videoStream;
  } catch (err) {
    alert("カメラのアクセスが拒否されたか、利用できません。");
  }
}

// === MediaPipe (顔認識) のセットアップ ===
async function setupMediaPipe() {
  const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
  faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numFaces: 1
  });
}

// === 顔画像のキャプチャとくり抜き ===
function captureFace() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  
  // カメラ映像から顔の中心部分を正方形にクロップして描画
  const size = Math.min(captureVideo.videoWidth, captureVideo.videoHeight);
  const sx = (captureVideo.videoWidth - size) / 2;
  const sy = (captureVideo.videoHeight - size) / 2;
  
  ctx.beginPath();
  ctx.arc(128, 128, 128, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(captureVideo, sx, sy, size, size, 0, 0, 256, 256);
  
  enemyTextureUrl = canvas.toDataURL('image/png');
  document.getElementById('preview-face').src = enemyTextureUrl;
  
  // A-Frameのアセットにセット
  document.getElementById('enemy-texture').setAttribute('src', enemyTextureUrl);
  
  captureBtn.classList.add('hidden');
  modeSelection.classList.remove('hidden');
}

// === ゲーム開始 ===
function startGame(mode) {
  gameState.mode = mode;
  gameState.score = 0;
  gameState.life = 3;
  gameState.isPlaying = true;
  
  uiSetup.classList.add('hidden');
  uiHud.classList.remove('hidden');
  updateHUD();

  // ループ処理開始
  lastVideoTime = -1;
  requestAnimationFrame(gameLoop);
  
  // 敵のスポーンタイマー開始 (2秒に1回)
  setInterval(spawnEnemy, 2000);
}

// === メインゲームループ (MediaPipe処理 + 判定) ===
let lastVideoTime = -1;
function gameLoop() {
  if (!gameState.isPlaying) return;

  // 1. 口の開閉判定（ビーム発射）
  if (bgCamera.currentTime !== lastVideoTime && faceLandmarker) {
    lastVideoTime = bgCamera.currentTime;
    const results = faceLandmarker.detectForVideo(bgCamera, performance.now());
    
    if (results.faceLandmarks.length > 0) {
      const landmarks = results.faceLandmarks[0];
      // 上唇(13)と下唇(14)の距離を計算
      const upperLip = landmarks[13];
      const lowerLip = landmarks[14];
      const mouthOpenDistance = Math.abs(upperLip.y - lowerLip.y);

      // 閾値を超えたらビーム発射 (クールダウン管理)
      if (mouthOpenDistance > 0.05 && gameState.beamCooldown <= 0) {
        shootBullet('beam');
        gameState.beamCooldown = 100; // 約1.5秒のクールダウン
        beamCharge.innerText = "Beam: チャージ中...";
        beamCharge.style.color = "red";
      }
    }
  }

  if (gameState.beamCooldown > 0) {
    gameState.beamCooldown--;
    if (gameState.beamCooldown === 0) {
      beamCharge.innerText = "Beam: 準備OK (口を開けて発射)";
      beamCharge.style.color = "white";
    }
  }

  requestAnimationFrame(gameLoop);
}

// === 射撃システム ===
function shootBullet(type) {
  const cameraEl = document.querySelector('a-camera');
  const bullet = document.createElement('a-sphere');
  
  // カメラの位置と向いている方向を取得
  const position = cameraEl.getAttribute('position');
  const rotation = cameraEl.getAttribute('rotation');
  
  bullet.setAttribute('position', position);
  bullet.setAttribute('radius', type === 'beam' ? '0.5' : '0.1');
  bullet.setAttribute('color', type === 'beam' ? '#00ffff' : '#ffff00');
  if(type === 'beam') bullet.setAttribute('opacity', '0.7');

  // カスタムコンポーネント（弾の移動と当たり判定）を付与
  bullet.setAttribute('bullet-behavior', `speed: ${type === 'beam' ? 1.0 : 0.5}; power: ${type === 'beam' ? 5 : 1}`);
  gameEntities.appendChild(bullet);
}

// === 敵スポーンシステム ===
function spawnEnemy() {
  if (!gameState.isPlaying) return;

  const enemy = document.createElement('a-sphere');
  
  // プレイヤーの周囲にランダム配置 (半径5〜10m)
  const angle = Math.random() * Math.PI * 2;
  const radius = 5 + Math.random() * 5;
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  const y = 1 + Math.random() * 3; // 高さ 1m〜4m

  // 10%の確率で巨大ボス
  const isBoss = Math.random() < 0.1;
  const size = isBoss ? 2.0 : 0.8;
  const hp = isBoss ? 5 : 1;

  enemy.setAttribute('position', {x: x, y: y, z: z});
  enemy.setAttribute('radius', size);
  enemy.setAttribute('src', '#enemy-texture'); // キャプチャした顔テクスチャ
  enemy.classList.add('enemy');
  enemy.setAttribute('enemy-behavior', `hp: ${hp}; speed: ${isBoss ? 0.02 : 0.05}`);
  
  gameEntities.appendChild(enemy);
}

// === HUD更新・ゲームオーバー処理 ===
function updateHUD() {
  scoreDisplay.innerText = `Score: ${gameState.score}`;
  lifeDisplay.innerText = `Life: ${'♥'.repeat(gameState.life)}`;
  
  if (gameState.life <= 0) {
    gameState.isPlaying = false;
    uiHud.classList.add('hidden');
    uiResult.classList.remove('hidden');
    document.getElementById('final-score').innerText = `Final Score: ${gameState.score}`;
  }
}

// === A-Frame カスタムコンポーネント ===

// 【弾の挙動コンポーネント】
AFRAME.registerComponent('bullet-behavior', {
  schema: { speed: { default: 0.5 }, power: { default: 1 } },
  init: function () {
    // カメラが向いている方向（Z軸のマイナス方向）ベクトルを計算
    const cameraEl = document.querySelector('a-camera');
    const direction = new THREE.Vector3(0, 0, -1);
    direction.applyQuaternion(cameraEl.object3D.quaternion);
    this.velocity = direction.multiplyScalar(this.data.speed);
    this.aliveTimer = 0;
  },
  tick: function () {
    // 弾を前方に移動
    this.el.object3D.position.add(this.velocity);
    this.aliveTimer++;
    
    // 遠くに行ったら削除
    if (this.aliveTimer > 100) {
      this.el.parentNode.removeChild(this.el);
      return;
    }

    // 当たり判定 (簡易距離チェック)
    const enemies = document.querySelectorAll('.enemy');
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      const distance = this.el.object3D.position.distanceTo(enemy.object3D.position);
      const enemyRadius = parseFloat(enemy.getAttribute('radius'));
      
      if (distance < enemyRadius + parseFloat(this.el.getAttribute('radius'))) {
        // 命中
        enemy.components['enemy-behavior'].takeDamage(this.data.power);
        this.el.parentNode.removeChild(this.el); // 弾消滅
        break;
      }
    }
  }
});

// 【敵の挙動コンポーネント】
AFRAME.registerComponent('enemy-behavior', {
  schema: { hp: { default: 1 }, speed: { default: 0.05 } },
  init: function () {
    this.hp = this.data.hp;
  },
  tick: function () {
    // プレイヤー（原点 0, 1.6, 0）に向かって移動
    const target = new THREE.Vector3(0, 1.6, 0);
    const direction = target.clone().sub(this.el.object3D.position).normalize();
    this.el.object3D.position.add(direction.multiplyScalar(this.data.speed));

    // プレイヤーにぶつかったらダメージ
    if (this.el.object3D.position.distanceTo(target) < 1.0) {
      gameState.life--;
      updateHUD();
      this.el.parentNode.removeChild(this.el);
    }
  },
  takeDamage: function (amount) {
    this.hp -= amount;
    if (this.hp <= 0) {
      gameState.score += this.data.hp === 1 ? 100 : 1000; // ボスは高得点
      updateHUD();
      // 爆発アニメーションの代わりに縮小して消す
      this.el.setAttribute('animation', 'property: scale; to: 0 0 0; dur: 200');
      setTimeout(() => {
        if(this.el.parentNode) this.el.parentNode.removeChild(this.el);
      }, 200);
    }
  }
});

// 起動
init();