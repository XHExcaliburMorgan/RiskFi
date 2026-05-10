const ROUND_DURATION = 60;
const BASE_TOKEN_REWARD = 1;
const JACKPOT_INCREMENT = 0.2;
const JACKPOT_ODDS = 625;
const DEFAULT_STAKE = 10000;
const AUTO_BOT_COUNT = 10;
const INITIAL_PLAYER_U_BALANCE = 10000;
const FORM_STORAGE_KEY = "lever-arena-form";

const state = {
  round: 1,
  countdown: ROUND_DURATION,
  status: "betting",
  phase: "betting",
  jackpotPool: JACKPOT_INCREMENT,
  carryOverPool: 0,
  playerUBalance: INITIAL_PLAYER_U_BALANCE,
  playerTokenBalance: 0,
  bets: [],
  settledBets: [],
  roundFeed: [],
  bubblePhysics: new Map(),
  loopHandle: null,
  secondHandle: null,
  transitionHandles: []
};

const pool = document.getElementById("bubble-pool");
const leaderboard = document.getElementById("leaderboard");
const roundNumberEl = document.getElementById("round-number");
const roundStatusEl = document.getElementById("round-status");
const countdownEl = document.getElementById("countdown");
const outcomeDirectionEl = document.getElementById("outcome-direction");
const roundPrizeEl = document.getElementById("round-prize");
const jackpotPoolEl = document.getElementById("jackpot-pool");
const activeBetsEl = document.getElementById("active-bets");
const roundSummaryEl = document.getElementById("round-summary");
const ringProgressEl = document.getElementById("ring-progress");
const form = document.getElementById("bet-form");
const stakeInput = document.getElementById("stake");
const leverageInput = document.getElementById("leverage");
const leverageDisplayEl = document.getElementById("leverage-display");
const positionPreviewEl = document.getElementById("position-preview");
const playerRoundPositionEl = document.getElementById("player-round-position");
const playerRoundShareEl = document.getElementById("player-round-share");
const survivalPreviewEl = document.getElementById("survival-preview");
const eliminationPreviewEl = document.getElementById("elimination-preview");
const playerUBalanceEl = document.getElementById("player-u-balance");
const playerTokenBalanceEl = document.getElementById("player-token-balance");
const playerUBalanceChangeEl = document.getElementById("player-u-balance-change");
const playerTokenBalanceChangeEl = document.getElementById("player-token-balance-change");
const rowTemplate = document.getElementById("leaderboard-row-template");
const roundFeedEl = document.getElementById("round-feed");
let lastJackpotDistributed = 0;
const balanceEffectHandles = new WeakMap();
const bubbleCountAnimations = new WeakMap();
const bubbleDeltaTimers = new WeakMap();
const dragState = {
  bubbleId: null,
  pointerId: null,
  offsetX: 0,
  offsetY: 0
};

const botNames = [
  "Nova", "Atlas", "Mina", "Kite", "Echo", "Rex", "Tao", "Iris", "Flux", "Zed",
  "Luna", "Orion", "Pixel", "Jade", "Bolt", "Nami", "Skye", "Aero", "Vega", "Coco"
];

const formatNumber = (value, digits = 2) =>
  new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits
  }).format(value);

const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

function createBet({ playerName, stake, leverage, isBot = false }) {
  return {
    id: crypto.randomUUID(),
    playerName,
    stake,
    leverage,
    isBot,
    status: "pending",
    alive: null,
    finalPosition: 0,
    poolReward: 0,
    tokenReward: 0,
    jackpotReward: 0,
    pnl: 0
  };
}

function averageLeverage(stakeA, leverageA, stakeB, leverageB) {
  const totalStake = stakeA + stakeB;
  if (totalStake <= 0) {
    return 1;
  }
  return ((stakeA * leverageA) + (stakeB * leverageB)) / totalStake;
}

function addBet(bet) {
  if (state.status !== "betting") {
    return false;
  }

  if (!bet.isBot) {
    const existingBet = state.bets.find((item) =>
      !item.isBot &&
      item.playerName === bet.playerName
    );

    if (existingBet) {
      const addedPosition = bet.stake * bet.leverage;
      existingBet.leverage = averageLeverage(existingBet.stake, existingBet.leverage, bet.stake, bet.leverage);
      existingBet.stake += bet.stake;
      existingBet.pendingPositionGain = (existingBet.pendingPositionGain || 0) + addedPosition;
      render();
      return true;
    }
  }

  state.bets.push(bet);
  const rect = pool.getBoundingClientRect();
  const radius = bubbleRadius(bet.stake, bet.leverage);
  const topInset = poolTopInset();
  state.bubblePhysics.set(bet.id, {
    x: Math.max(radius, Math.random() * Math.max(radius, rect.width - radius)),
    y: Math.max(topInset + radius, topInset + Math.random() * Math.max(radius, rect.height - topInset - radius)),
    vx: (Math.random() - 0.5) * 1.3,
    vy: (Math.random() - 0.5) * 1.3
  });
  render();
  return true;
}

function bubbleRadius(stake, leverage) {
  const positionSize = Math.max(1, stake * Math.max(1, leverage));
  const scaled = Math.log10(positionSize + 1);
  return Math.max(24, Math.min(132, 12 + scaled * 22));
}

function poolTopInset() {
  const overlay = pool.querySelector(".pool-overlay");
  if (!overlay) {
    return 16;
  }
  return overlay.offsetHeight + 28;
}

function formatBubblePosition(value, compact = false) {
  return compact ? `${formatNumber(value, 0)}U` : `${formatNumber(value)} U`;
}

function formatBubbleDelta(value, compact = false) {
  if (!compact) {
    return `+${formatNumber(value)} U`;
  }

  if (value >= 1000000) {
    return `+${formatNumber(value / 1000000, 1)}M`;
  }
  if (value >= 1000) {
    return `+${formatNumber(value / 1000, 1)}K`;
  }
  return `+${formatNumber(value, 0)}`;
}

function currentPlayerName() {
  return String(document.getElementById("player-name").value || "").trim();
}

function animateBubblePositionValue(bubble, value, compact = false) {
  const positionEl = bubble.querySelector(".bubble-position");
  const previousValue = Number(bubble.dataset.displayPosition || value);
  const activeAnimation = bubbleCountAnimations.get(bubble);

  if (activeAnimation) {
    window.cancelAnimationFrame(activeAnimation);
  }

  if (Math.abs(previousValue - value) < 0.01) {
    bubble.dataset.displayPosition = String(value);
    positionEl.textContent = formatBubblePosition(value, compact);
    return;
  }

  const startedAt = performance.now();
  const duration = 420;

  const step = (now) => {
    const progress = Math.min(1, (now - startedAt) / duration);
    const eased = 1 - ((1 - progress) ** 3);
    const currentValue = previousValue + ((value - previousValue) * eased);
    bubble.dataset.displayPosition = String(currentValue);
    positionEl.textContent = formatBubblePosition(currentValue, compact);

    if (progress < 1) {
      const handle = window.requestAnimationFrame(step);
      bubbleCountAnimations.set(bubble, handle);
      return;
    }

    bubble.dataset.displayPosition = String(value);
    positionEl.textContent = formatBubblePosition(value, compact);
    bubbleCountAnimations.delete(bubble);
  };

  const handle = window.requestAnimationFrame(step);
  bubbleCountAnimations.set(bubble, handle);
}

function showBubbleIncrease(bubble, amount, compact = false) {
  if (!amount || amount <= 0) {
    return;
  }

  const deltaEl = bubble.querySelector(".bubble-delta");
  bubble.classList.remove("growing");
  void bubble.offsetWidth;
  bubble.classList.add("growing");
  deltaEl.textContent = formatBubbleDelta(amount, compact);
  deltaEl.classList.add("show");

  const existingTimer = bubbleDeltaTimers.get(bubble);
  if (existingTimer) {
    window.clearTimeout(existingTimer);
  }

  const timer = window.setTimeout(() => {
    bubble.classList.remove("growing");
    deltaEl.classList.remove("show");
    deltaEl.textContent = "";
  }, 1250);

  bubbleDeltaTimers.set(bubble, timer);
}

function attachBubbleDrag(bubble) {
  if (bubble.dataset.dragBound === "true") {
    return;
  }

  bubble.dataset.dragBound = "true";
  bubble.addEventListener("pointerdown", (event) => {
    const physics = state.bubblePhysics.get(bubble.dataset.id);
    if (!physics) {
      return;
    }

    dragState.bubbleId = bubble.dataset.id;
    dragState.pointerId = event.pointerId;
    dragState.offsetX = event.clientX - physics.x;
    dragState.offsetY = event.clientY - physics.y;
    bubble.classList.add("dragging");
    bubble.setPointerCapture(event.pointerId);
    physics.vx = 0;
    physics.vy = 0;
    event.preventDefault();
  });
}

function updateHUD() {
  const source = state.settledBets.length ? state.settledBets : state.bets;
  const playerRoundPosition = source
    .filter((bet) => !bet.isBot)
    .reduce((sum, bet) => sum + (bet.stake * bet.leverage), 0);
  const totalRoundPosition = source
    .reduce((sum, bet) => sum + (bet.stake * bet.leverage), 0);
  const playerRoundShare = totalRoundPosition > 0
    ? (playerRoundPosition / totalRoundPosition) * 100
    : 0;

  roundNumberEl.textContent = String(state.round);
  countdownEl.textContent = String(state.countdown);
  outcomeDirectionEl.textContent = state.status === "betting"
    ? "独立判定"
    : state.phase === "complete"
      ? "结算完成"
      : "生存判定中";
  roundPrizeEl.textContent = `${formatNumber(currentPrizePool())} USDT`;
  jackpotPoolEl.textContent = `${formatNumber(state.jackpotPool, 3)} 枚`;
  activeBetsEl.textContent = String(state.bets.length);
  playerUBalanceEl.textContent = `${formatNumber(state.playerUBalance, 2)} U`;
  playerTokenBalanceEl.textContent = `${formatNumber(state.playerTokenBalance, 4)} Token`;
  playerRoundPositionEl.textContent = `${formatNumber(playerRoundPosition)} U`;
  playerRoundShareEl.textContent = `${formatNumber(playerRoundShare, 2)}%`;

  const progress = (state.countdown / ROUND_DURATION) * 314.16;
  ringProgressEl.style.strokeDashoffset = `${314.16 - progress}`;

  if (state.status === "betting") {
    roundStatusEl.textContent = "下注中";
    roundStatusEl.className = "status-badge betting";
  } else {
    roundStatusEl.textContent = "判生死";
    roundStatusEl.className = "status-badge settling";
  }
}

function updatePositionPreview() {
  const stake = Number(stakeInput.value) || 0;
  const leverage = Number(leverageInput.value) || 1;
  const position = stake * leverage;
  const survivalRate = 100 / leverage;

  leverageDisplayEl.textContent = `x${leverage}`;
  positionPreviewEl.textContent = `${formatNumber(position)} U`;
  survivalPreviewEl.textContent = `${formatNumber(survivalRate, 2)}%`;
  eliminationPreviewEl.textContent = `${formatNumber(100 - survivalRate, 2)}%`;
}

function showBalanceDelta(targetEl, changeEl, amount, unit) {
  if (!amount) {
    return;
  }

  const directionClass = amount > 0 ? "up" : "down";
  targetEl.classList.remove("balance-up", "balance-down");
  changeEl.className = "balance-change";

  void targetEl.offsetWidth;

  targetEl.classList.add(amount > 0 ? "balance-up" : "balance-down");
  changeEl.textContent = `${amount > 0 ? "+" : "-"}${formatNumber(Math.abs(amount), 4)} ${unit}`;
  changeEl.classList.add(directionClass);

  const previousHandle = balanceEffectHandles.get(changeEl);
  if (previousHandle) {
    window.clearTimeout(previousHandle);
  }

  const handle = window.setTimeout(() => {
    targetEl.classList.remove("balance-up", "balance-down");
    changeEl.className = "balance-change";
    changeEl.textContent = "";
  }, 1300);

  balanceEffectHandles.set(changeEl, handle);
}

function submitPlayerBet() {
  const playerName = String(document.getElementById("player-name").value || "").trim();
  const stake = Number(stakeInput.value);
  const leverage = Number(leverageInput.value);

  if (!playerName || stake <= 0 || leverage < 1 || leverage > 1001 || stake > state.playerUBalance) {
    return false;
  }

  const success = addBet(createBet({ playerName, stake, leverage }));
  if (success) {
    state.playerUBalance -= stake;
    updatePositionPreview();
    persistFormState();
    render();
    showBalanceDelta(playerUBalanceEl, playerUBalanceChangeEl, -stake, "U");
  }

  return success;
}

function persistFormState() {
  const payload = {
    playerName: document.getElementById("player-name").value,
    stake: stakeInput.value,
    leverage: leverageInput.value
  };
  localStorage.setItem(FORM_STORAGE_KEY, JSON.stringify(payload));
}

function restoreFormState() {
  const raw = localStorage.getItem(FORM_STORAGE_KEY);
  if (!raw) {
    return;
  }

  try {
    const saved = JSON.parse(raw);
    if (saved.playerName) {
      document.getElementById("player-name").value = saved.playerName;
    }
    if (saved.stake) {
      stakeInput.value = saved.stake;
    }
    if (saved.leverage) {
      leverageInput.value = saved.leverage;
    }
  } catch {
    localStorage.removeItem(FORM_STORAGE_KEY);
  }
}

function pushFeed(message) {
  state.roundFeed.unshift({
    id: crypto.randomUUID(),
    message
  });
  state.roundFeed = state.roundFeed.slice(0, 10);
}

function currentPrizePool() {
  return state.bets.reduce((sum, bet) => sum + bet.stake, 0) + state.carryOverPool;
}

function renderLeaderboard() {
  leaderboard.innerHTML = "";
  const source = state.settledBets.length ? state.settledBets : state.bets;

  if (!source.length) {
    leaderboard.innerHTML = '<div class="round-summary">还没有仓位，先添加真人或机器人下注试试看。</div>';
    return;
  }

  const sorted = [...source].sort((a, b) => {
    const rewardA = a.poolReward + a.tokenReward + a.jackpotReward;
    const rewardB = b.poolReward + b.tokenReward + b.jackpotReward;
    return rewardB - rewardA || b.finalPosition - a.finalPosition || b.stake - a.stake;
  });

  sorted.forEach((bet) => {
    const node = rowTemplate.content.firstElementChild.cloneNode(true);
    node.querySelector(".leader-name").textContent = bet.playerName;
    node.querySelector(".leader-meta").textContent =
      `${formatNumber(bet.stake)}U 保证金 · x${formatNumber(bet.leverage, 2)}`;

    node.querySelector(".leader-reward").textContent =
      state.settledBets.length && bet.alive !== null
        ? `${bet.pnl >= 0 ? "+" : ""}${formatNumber(bet.pnl, 2)}U`
        : `${formatNumber(bet.stake)} 待判定`;

    let stateText = "待开奖";
    if (state.settledBets.length) {
      stateText = bet.alive === null
        ? "判定中"
        : bet.alive
          ? `存活仓位 ${formatNumber(bet.finalPosition)}${bet.jackpotReward ? ` · 大奖 ${formatNumber(bet.jackpotReward, 4)} Token` : ""}`
          : `结算亏损 ${formatNumber(Math.abs(bet.pnl), 2)}U · Token ${formatNumber(bet.tokenReward + bet.jackpotReward, 4)}`;
    }
    node.querySelector(".leader-state").textContent = stateText;
    leaderboard.appendChild(node);
  });
}

function renderSummary() {
  if (state.status === "settling" && state.phase === "reveal") {
    roundSummaryEl.textContent =
      "本回合已封盘，正在准备逐个判定仓位生存概率。";
    return;
  }

  if (state.status === "settling" && state.phase === "survival") {
    const resolvedCount = state.settledBets.filter((bet) => bet.alive !== null).length;
    roundSummaryEl.textContent =
      `本回合正在判定第 ${resolvedCount} / ${state.settledBets.length} 个仓位能否存活。`;
    return;
  }

  if (!state.settledBets.length) {
    roundSummaryEl.textContent =
      `本回合将按全场总仓位瓜分 ${formatNumber(BASE_TOKEN_REWARD)} Token，大奖池每回合累积 ${formatNumber(JACKPOT_INCREMENT, 1)} Token；若无人存活则本金池滚入下一回合。`;
    return;
  }

  const survivors = state.settledBets.filter((bet) => bet.alive);
  const jackpotHit = state.settledBets.some((bet) => bet.jackpotReward > 0);

  if (!survivors.length) {
    roundSummaryEl.textContent =
      `本回合所有仓位都被淘汰，本金池 ${formatNumber(state.carryOverPool)} USDT 已滚入下一回合；Token 仍按全场总仓位结算。`;
    return;
  }

  const survivorNames = survivors.map((bet) => bet.playerName).join("、");
  const jackpotText = jackpotHit
    ? `大奖已触发，${formatNumber(lastJackpotDistributed, 4)} Token 按全场总仓位分配。`
    : "大奖未触发，大奖池继续累积。";

  roundSummaryEl.textContent =
    `本回合存活玩家：${survivorNames}。本金池按存活仓位结算，Token 按全场总仓位结算。${jackpotText}`;
}

function renderBubbles() {
  const activeIds = new Set();
  const source = state.settledBets.length ? state.settledBets : state.bets;
  const playerName = currentPlayerName();
  const sizeValues = source.map((bet) => {
    if (bet.alive === false) {
      return Math.max(1, bet.stake);
    }
    return Math.max(1, bet.finalPosition || (bet.stake * bet.leverage));
  });
  const minSize = sizeValues.length ? Math.min(...sizeValues) : 1;
  const maxSize = sizeValues.length ? Math.max(...sizeValues) : 1;

  source.forEach((bet) => {
    activeIds.add(bet.id);
    let bubble = pool.querySelector(`[data-id="${bet.id}"]`);
    if (!bubble) {
      bubble = document.createElement("article");
      bubble.className = "bubble";
      bubble.dataset.id = bet.id;
      bubble.innerHTML = `
        <div class="bubble-content">
          <span class="bubble-name"></span>
          <span class="bubble-position"></span>
          <span class="bubble-delta"></span>
          <span class="bubble-leverage"></span>
          <span class="bubble-pnl"></span>
          <span class="bubble-status"></span>
        </div>
      `;
      pool.appendChild(bubble);
      attachBubbleDrag(bubble);
    }

    const currentSize = bet.alive === false
      ? Math.max(1, bet.stake)
      : Math.max(1, bet.finalPosition || (bet.stake * bet.leverage));
    const displayPosition = bet.finalPosition || (bet.stake * bet.leverage);
    const normalized = maxSize === minSize ? 0.5 : (currentSize - minSize) / (maxSize - minSize);
    const radius = 30 + normalized * 102;
    const pnlEl = bubble.querySelector(".bubble-pnl");
    const statusEl = bubble.querySelector(".bubble-status");
    const pnl = bet.pnl || 0;
    const isSettledView = state.settledBets.length > 0 && bet.alive !== null;
    const densityClass = radius < 52 ? "tiny" : radius < 76 ? "compact" : "";
    const finalClass = bet.alive === null
      ? "resolving"
      : pnl >= 0
        ? "win"
        : "loss";
    const ownClass = !bet.isBot && playerName && bet.playerName === playerName ? "own" : "";
    const draggingClass = dragState.bubbleId === bet.id ? "dragging" : "";

    bubble.style.width = `${radius * 2}px`;
    bubble.style.height = `${radius * 2}px`;
    bubble.style.fontSize = `${Math.max(9, Math.min(18, radius * 0.165))}px`;
    bubble.className = `bubble survival ${bet.alive === false ? "dead" : ""} ${bet.alive === null && state.status === "settling" ? "resolving" : finalClass} ${densityClass} ${ownClass} ${draggingClass}`.trim();
    bubble.querySelector(".bubble-name").textContent = bet.playerName;
    animateBubblePositionValue(bubble, displayPosition, radius < 52);
    bubble.querySelector(".bubble-leverage").textContent = `${formatNumber(100 / bet.leverage, 2)}%`;

    if (bet.pendingPositionGain) {
      showBubbleIncrease(bubble, bet.pendingPositionGain, radius < 76);
      bet.pendingPositionGain = 0;
    }
    if (isSettledView) {
      pnlEl.textContent = `${pnl >= 0 ? "+" : "-"}${formatNumber(Math.abs(pnl), 2)}U`;
      pnlEl.className = `bubble-pnl ${pnl >= 0 ? "profit" : "loss"}`;
      pnlEl.style.display = "block";
      statusEl.textContent = pnl >= 0 ? "结算盈利" : "结算亏损";
      statusEl.style.display = "inline-flex";
    } else if (bet.alive === null && state.status === "settling") {
      pnlEl.textContent = "";
      pnlEl.style.display = "none";
      statusEl.textContent = "判定中";
      statusEl.style.display = "inline-flex";
    } else {
      pnlEl.textContent = "";
      pnlEl.style.display = "none";
      statusEl.textContent = "";
      statusEl.style.display = "none";
    }
  });

  pool.querySelectorAll(".bubble").forEach((child) => {
    if (!activeIds.has(child.dataset.id)) {
      child.remove();
    }
  });
}

function render() {
  updateHUD();
  renderLeaderboard();
  renderSummary();
  renderBubbles();
  renderFeed();
}

function renderFeed() {
  roundFeedEl.innerHTML = "";

  if (!state.roundFeed.length) {
    roundFeedEl.innerHTML = '<div class="round-summary">这里会显示封盘、爆仓、幸存与大奖触发的播报。</div>';
    return;
  }

  state.roundFeed.forEach((item) => {
    const entry = document.createElement("article");
    entry.className = "feed-item";
    entry.innerHTML = item.message;
    roundFeedEl.appendChild(entry);
  });
}

function clearTransitionHandles() {
  state.transitionHandles.forEach((handle) => {
    window.clearTimeout(handle);
  });
  state.transitionHandles = [];
}

function scheduleStep(callback, delay) {
  const handle = window.setTimeout(callback, delay);
  state.transitionHandles.push(handle);
}

function finalizeRound(prizePool, jackpotHit, jackpotValue) {
  const survivors = state.settledBets.filter((bet) => bet.alive);
  const totalPosition = survivors.reduce((sum, bet) => sum + bet.finalPosition, 0);
  const totalTokenPosition = state.settledBets.reduce((sum, bet) => sum + (bet.stake * bet.leverage), 0);

  state.settledBets.forEach((bet) => {
    const nominalPosition = bet.stake * bet.leverage;
    bet.tokenReward = totalTokenPosition > 0 ? BASE_TOKEN_REWARD * (nominalPosition / totalTokenPosition) : 0;
    bet.jackpotReward = jackpotHit && totalTokenPosition > 0
      ? jackpotValue * (nominalPosition / totalTokenPosition)
      : 0;
  });

  lastJackpotDistributed = jackpotHit ? jackpotValue : 0;
  state.jackpotPool = jackpotHit ? JACKPOT_INCREMENT : state.jackpotPool + JACKPOT_INCREMENT;

  if (!survivors.length) {
    state.carryOverPool = prizePool;
    state.settledBets.forEach((bet) => {
      bet.pnl = -bet.stake;
    });
    pushFeed(`<strong>第 ${state.round} 回合：</strong>无人存活，${formatNumber(prizePool)} USDT 滚入下一回合。`);
    if (jackpotHit) {
      pushFeed(`<strong>大奖触发：</strong>${formatNumber(jackpotValue, 4)} Token 已按全场总仓位发放。`);
    }
  } else {
    state.carryOverPool = 0;
    survivors.forEach((bet) => {
      bet.poolReward = prizePool * (bet.finalPosition / totalPosition);
      bet.pnl = bet.poolReward - bet.stake;
    });
    state.settledBets
      .filter((bet) => !bet.alive)
      .forEach((bet) => {
        bet.pnl = -bet.stake;
      });
    pushFeed(`<strong>第 ${state.round} 回合：</strong>${survivors.length} 个仓位存活，开始按存活仓位分配本金池，按全场总仓位分配 Token。`);
    if (jackpotHit) {
      pushFeed(`<strong>大奖触发：</strong>${formatNumber(jackpotValue, 4)} Token 已按全场总仓位发放。`);
    }
  }

  state.settledBets
    .filter((bet) => !bet.isBot)
    .forEach((bet) => {
      state.playerUBalance += bet.poolReward;
      state.playerTokenBalance += bet.tokenReward + bet.jackpotReward;
    });

  const uDelta = state.settledBets
    .filter((bet) => !bet.isBot)
    .reduce((sum, bet) => sum + bet.poolReward, 0);
  const tokenDelta = state.settledBets
    .filter((bet) => !bet.isBot)
    .reduce((sum, bet) => sum + bet.tokenReward + bet.jackpotReward, 0);

  state.phase = "complete";
  render();
  showBalanceDelta(playerUBalanceEl, playerUBalanceChangeEl, uDelta, "U");
  showBalanceDelta(playerTokenBalanceEl, playerTokenBalanceChangeEl, tokenDelta, "Token");
  scheduleStep(() => {
    startNextRound();
  }, 4200);
}

function resolveRound() {
  if (state.status === "settling") {
    return;
  }

  clearTransitionHandles();
  state.status = "settling";
  state.phase = "reveal";

  const prizePool = currentPrizePool();
  const jackpotHit = Math.floor(Math.random() * JACKPOT_ODDS) === 0;
  const jackpotValue = state.jackpotPool;
  lastJackpotDistributed = 0;

  state.settledBets = state.bets.map((bet) => {
    const survived = Math.random() < 1 / bet.leverage;
    const finalPosition = survived ? bet.stake * bet.leverage : 0;

    return {
      ...bet,
      status: "settled",
      alive: null,
      finalPosition: 0,
      resolvedAlive: survived,
      resolvedPosition: finalPosition
    };
  });

  pushFeed(`<strong>第 ${state.round} 回合封盘：</strong>开始独立判定全部仓位的生存概率。`);
  render();

  scheduleStep(() => {
    state.phase = "survival";
    render();

    state.settledBets.forEach((bet, index) => {
      scheduleStep(() => {
        bet.alive = bet.resolvedAlive;
        bet.finalPosition = bet.resolvedPosition;
        bet.pnl = bet.alive ? 0 : -bet.stake;

        if (bet.alive) {
          pushFeed(`<strong>${bet.playerName}</strong> 存活，仓位放大到 ${formatNumber(bet.finalPosition)}。`);
        } else {
          pushFeed(`<strong>${bet.playerName}</strong> 未通过 x${formatNumber(bet.leverage, 2)} 的生存概率，亏损 ${formatNumber(bet.stake)}U。`);
        }

        render();
      }, 500 + index * 320);
    });

    scheduleStep(() => {
      finalizeRound(prizePool, jackpotHit, jackpotValue);
    }, 700 + state.settledBets.length * 320);
  }, 900);
}

function startNextRound() {
  clearTransitionHandles();
  state.round += 1;
  state.countdown = ROUND_DURATION;
  state.status = "betting";
  state.phase = "betting";
  state.bets = [];
  state.settledBets = [];
  lastJackpotDistributed = 0;
  state.bubblePhysics.clear();
  pool.querySelectorAll(".bubble").forEach((bubble) => bubble.remove());
  seedBots(AUTO_BOT_COUNT);
  pushFeed(`<strong>第 ${state.round} 回合：</strong>开放下注。`);
  render();
}

function tick() {
  if (state.status !== "betting") {
    return;
  }

  state.countdown -= 1;
  if (state.countdown <= 0) {
    state.countdown = 0;
    render();
    resolveRound();
    return;
  }

  render();
}

function animateBubbles() {
  const source = state.settledBets.length ? state.settledBets : state.bets;
  const rect = pool.getBoundingClientRect();
  const topInset = poolTopInset();

  source.forEach((bet) => {
    const physics = state.bubblePhysics.get(bet.id);
    const bubble = pool.querySelector(`[data-id="${bet.id}"]`);
    if (!physics || !bubble) {
      return;
    }

    if (dragState.bubbleId === bet.id) {
      return;
    }

    const radius = bubble.offsetWidth / 2;
    physics.x += physics.vx;
    physics.y += physics.vy;

    if (physics.x < radius || physics.x > rect.width - radius) {
      physics.vx *= -1;
      physics.x = Math.max(radius, Math.min(rect.width - radius, physics.x));
    }

    if (physics.y < topInset + radius || physics.y > rect.height - radius) {
      physics.vy *= -1;
      physics.y = Math.max(topInset + radius, Math.min(rect.height - radius, physics.y));
    }
  });

  for (let i = 0; i < source.length; i += 1) {
    for (let j = i + 1; j < source.length; j += 1) {
      const a = source[i];
      const b = source[j];
      const pa = state.bubblePhysics.get(a.id);
      const pb = state.bubblePhysics.get(b.id);
      const bubbleA = pool.querySelector(`[data-id="${a.id}"]`);
      const bubbleB = pool.querySelector(`[data-id="${b.id}"]`);

      if (!pa || !pb || !bubbleA || !bubbleB) {
        continue;
      }

      const ra = bubbleA.offsetWidth / 2;
      const rb = bubbleB.offsetWidth / 2;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const distance = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const minimum = ra + rb + 6;

      if (distance < minimum) {
        const overlap = (minimum - distance) / 2;
        const nx = dx / distance;
        const ny = dy / distance;

        pa.x -= nx * overlap;
        pa.y -= ny * overlap;
        pb.x += nx * overlap;
        pb.y += ny * overlap;

        pa.vx -= nx * 0.03;
        pa.vy -= ny * 0.03;
        pb.vx += nx * 0.03;
        pb.vy += ny * 0.03;
      }
    }
  }

  source.forEach((bet) => {
    const physics = state.bubblePhysics.get(bet.id);
    const bubble = pool.querySelector(`[data-id="${bet.id}"]`);
    if (!physics || !bubble) {
      return;
    }
    bubble.style.transform = `translate(${physics.x - bubble.offsetWidth / 2}px, ${physics.y - bubble.offsetHeight / 2}px)`;
  });

  state.loopHandle = window.requestAnimationFrame(animateBubbles);
}

function seedBots(count) {
  for (let i = 0; i < count; i += 1) {
    if (state.status !== "betting") {
      break;
    }
    const botName = `${botNames[randomInt(0, botNames.length - 1)]}-${randomInt(10, 99)}`;
    addBet(createBet({
      playerName: botName,
      stake: randomInt(1, 1001),
      leverage: randomInt(1, 1001),
      isBot: true
    }));
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  submitPlayerBet();
});

stakeInput.addEventListener("input", updatePositionPreview);
leverageInput.addEventListener("input", updatePositionPreview);
stakeInput.addEventListener("input", persistFormState);
leverageInput.addEventListener("input", persistFormState);
document.getElementById("player-name").addEventListener("input", persistFormState);

window.addEventListener("resize", () => {
  state.bets.forEach((bet) => {
    const physics = state.bubblePhysics.get(bet.id);
    if (physics) {
      physics.vx *= 0.96;
      physics.vy *= 0.96;
    }
  });
});

seedBots(AUTO_BOT_COUNT);
document.getElementById("player-name").value = "玩家1";
stakeInput.value = String(DEFAULT_STAKE);
restoreFormState();
updatePositionPreview();
persistFormState();
render();
state.secondHandle = window.setInterval(tick, 1000);
state.loopHandle = window.requestAnimationFrame(animateBubbles);

window.addEventListener("pointermove", (event) => {
  if (!dragState.bubbleId || event.pointerId !== dragState.pointerId) {
    return;
  }

  const physics = state.bubblePhysics.get(dragState.bubbleId);
  const bubble = pool.querySelector(`[data-id="${dragState.bubbleId}"]`);
  if (!physics || !bubble) {
    return;
  }

  const rect = pool.getBoundingClientRect();
  const radius = bubble.offsetWidth / 2;
  const topInset = poolTopInset();
  const nextX = event.clientX - dragState.offsetX;
  const nextY = event.clientY - dragState.offsetY;

  physics.x = Math.max(radius, Math.min(rect.width - radius, nextX));
  physics.y = Math.max(topInset + radius, Math.min(rect.height - radius, nextY));
  physics.vx = 0;
  physics.vy = 0;
});

window.addEventListener("pointerup", (event) => {
  if (!dragState.bubbleId || event.pointerId !== dragState.pointerId) {
    return;
  }

  const bubble = pool.querySelector(`[data-id="${dragState.bubbleId}"]`);
  if (bubble) {
    bubble.classList.remove("dragging");
  }

  dragState.bubbleId = null;
  dragState.pointerId = null;
  dragState.offsetX = 0;
  dragState.offsetY = 0;
});
