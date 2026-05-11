/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import confetti from 'canvas-confetti';
import { Trophy, Play, RotateCcw, Volume2, Timer, Star } from 'lucide-react';

// --- CONFIG ---
const GAME_DURATION = 40;
const MAX_LETTERS = 18;
const LETTER_SPEED_MIN = 0.8;
const LETTER_SPEED_MAX = 2.2;

const VOWELS = ['a', 'ă', 'â', 'e', 'ê', 'i', 'o', 'ô', 'ơ', 'u', 'ư', 'y'];
const PRIORITY_TARGETS = ['ă', 'â', 'ơ', 'ê', 'ư', 'đ'];
const TARGET_POOL = [...VOWELS, 'đ'];
const CONSONANTS = ['b', 'c', 'd', 'đ', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'q', 'r', 's', 't', 'v', 'x'];
const ALL_LETTERS = [...VOWELS, ...CONSONANTS];

interface LetterInstance {
  id: string;
  char: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  font: string;
  isUppercase: boolean;
}

const COLORS = [
  'bg-yellow-400 border-yellow-600 text-red-600',
  'bg-pink-400 border-pink-600 text-white',
  'bg-blue-400 border-blue-600 text-white',
  'bg-green-400 border-green-600 text-white',
  'bg-orange-400 border-orange-600 text-white',
];

const FONTS = [
  'font-sans',
  'font-serif',
  'font-mono',
  'font-rounded',
  'font-tech',
];

export default function App() {
  const [gameState, setGameState] = useState<'START' | 'PLAYING' | 'END'>('START');
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(GAME_DURATION);
  const [currentTarget, setCurrentTarget] = useState('');
  const [letters, setLetters] = useState<LetterInstance[]>([]);
  const [collected, setCollected] = useState<string[]>([]);
  const [targetCatchCount, setTargetCatchCount] = useState(0);
  const [claw, setClaw] = useState<{ x: number, y: number, active: boolean }>({ x: 0, y: 0, active: false });
  const [toast, setToast] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
  const [isReminderActive, setIsReminderActive] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const playAreaRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<number>(null);

  // --- AUDIO HELPERS ---
  const initAudio = () => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
  };

  const playSound = (type: 'correct' | 'wrong' | 'target' | 'end' | 'tick') => {
    if (!audioCtxRef.current) return;
    const ctx = audioCtxRef.current;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'correct') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(1046.50, now + 0.1);
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
      osc.start(now); osc.stop(now + 0.3);
    } else if (type === 'wrong') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(50, now + 0.2);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
      osc.start(now); osc.stop(now + 0.2);
    } else if (type === 'target') {
      // Âm thanh "Ding-ding-ding!" dài hơn, rõ ràng hơn để báo hiệu đổi chữ
      const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      notes.forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, now + i * 0.15);
        o.connect(g);
        g.connect(ctx.destination);
        g.gain.setValueAtTime(0.4, now + i * 0.15);
        g.gain.exponentialRampToValueAtTime(0.01, now + i * 0.15 + 0.4);
        o.start(now + i * 0.15); o.stop(now + i * 0.15 + 0.4);
      });
    } else if (type === 'tick') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(800, now);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.05);
      osc.start(now); osc.stop(now + 0.05);
    } else if (type === 'end') {
      // Âm thanh chúc mừng sôi động hơn (hợp âm C Major túi bụi)
      const freqs = [261.63, 329.63, 392.00, 523.25, 659.25];
      freqs.forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, now + i * 0.1);
        o.connect(g);
        g.connect(ctx.destination);
        g.gain.setValueAtTime(0.3, now + i * 0.1);
        g.gain.exponentialRampToValueAtTime(0.01, now + i * 0.1 + 0.8);
        o.start(now + i * 0.1); o.stop(now + i * 0.1 + 0.8);
      });
    }
  };

  const speak = (text: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'vi-VN';
      u.rate = 0.9;
      window.speechSynthesis.speak(u);
    }
  };

  const getRandomTarget = useCallback(() => {
    // 70% cơ hội chọn từ danh sách ưu tiên
    const pool = Math.random() < 0.7 ? PRIORITY_TARGETS : TARGET_POOL;
    return pool[Math.floor(Math.random() * pool.length)];
  }, []);

  // --- GAME LOGIC ---
  const spawnLetter = useCallback((specificChar?: string) => {
    if (!playAreaRef.current) return;
    const width = playAreaRef.current.clientWidth;
    const height = playAreaRef.current.clientHeight;
    
    const char = specificChar || (Math.random() < 0.4 ? currentTarget : ALL_LETTERS[Math.floor(Math.random() * ALL_LETTERS.length)]);
    const angle = Math.random() * Math.PI * 2;
    const speed = LETTER_SPEED_MIN + Math.random() * (LETTER_SPEED_MAX - LETTER_SPEED_MIN);

    const newLetter: LetterInstance = {
      id: Math.random().toString(36).substr(2, 9),
      char,
      x: Math.random() * (width - 60),
      y: Math.random() * (height - 60),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      font: FONTS[Math.floor(Math.random() * FONTS.length)],
      isUppercase: Math.random() > 0.5,
    };
    
    setLetters(prev => [...prev, newLetter]);
  }, [currentTarget]);

  useEffect(() => {
    if (gameState !== 'PLAYING') return;

    const moveLetters = () => {
      if (!playAreaRef.current) return;
      const width = playAreaRef.current.clientWidth;
      const height = playAreaRef.current.clientHeight;

      setLetters(prev => prev.map(l => {
        let nx = l.x + l.vx;
        let ny = l.y + l.vy;
        let nvx = l.vx;
        let nvy = l.vy;

        if (nx <= 0 || nx >= width - 60) nvx *= -1;
        if (ny <= 0 || ny >= height - 60) nvy *= -1;

        return {
          ...l,
          x: Math.max(0, Math.min(nx, width - 60)),
          y: Math.max(0, Math.min(ny, height - 60)),
          vx: nvx,
          vy: nvy
        };
      }));

      requestRef.current = requestAnimationFrame(moveLetters);
    };

    requestRef.current = requestAnimationFrame(moveLetters);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [gameState]);

  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 6 && prev > 1) {
          playSound('tick');
        }
        if (prev <= 1) {
          setGameState('END');
          playSound('end');
          confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [gameState]);

  const handleStart = () => {
    initAudio();
    setScore(0);
    setTimeLeft(GAME_DURATION);
    setCollected([]);
    setLetters([]);
    const initialTarget = getRandomTarget();
    setCurrentTarget(initialTarget);
    setGameState('PLAYING');
    playSound('target');
  };

  const handleCatch = (letter: LetterInstance) => {
    setClaw({ x: letter.x + 30, y: letter.y, active: true });
    setTimeout(() => setClaw(prev => ({ ...prev, active: false })), 300);

    if (letter.char === currentTarget) {
      setScore(prev => prev + 10);
      setCollected(prev => [...prev, letter.char]);
      setToast({ text: 'Chính xác! +10', type: 'success' });
      playSound('correct');
      setLetters(prev => prev.filter(l => l.id !== letter.id));
      
      const newCount = targetCatchCount + 1;
      if (newCount >= 3) {
        setTargetCatchCount(0);
        let nextTarget = getRandomTarget();
        while (nextTarget === currentTarget) {
          nextTarget = getRandomTarget();
        }
        setCurrentTarget(nextTarget);
        playSound('target');
      } else {
        setTargetCatchCount(newCount);
      }
    } else {
      setScore(prev => Math.max(0, prev - 5));
      setToast({ text: 'Sai rồi! -5', type: 'error' });
      playSound('wrong');
    }
    
    setTimeout(() => setToast(null), 1000);
  };

  useEffect(() => {
    if (gameState === 'PLAYING') {
      const currentLetters = letters;
      const hasTarget = currentLetters.some(l => l.char === currentTarget);
      if (currentLetters.length < MAX_LETTERS) {
        // Luôn ưu tiên tạo chữ mục tiêu nếu chưa có trên màn hình
        spawnLetter(!hasTarget ? currentTarget : undefined);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [letters.length, gameState, currentTarget, spawnLetter]);

  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    
    const reminderInterval = setInterval(() => {
      setIsReminderActive(true);
      setTimeout(() => setIsReminderActive(false), 1000);
    }, 3000);

    return () => clearInterval(reminderInterval);
  }, [gameState]);

  const getScoreRating = (s: number) => {
    if (s >= 120) return { rank: 'XUẤT SẮC', eng: 'EXCELLENT!', msg: 'Bạn thật là thiên tài gắp chữ!', emsg: 'You are a letter-catching genius!' };
    if (s >= 80) return { rank: 'GIỎI', eng: 'GREAT WORK!', msg: 'Làm tốt lắm, hãy tiếp tục phát huy nhé!', emsg: 'Well done, keep it up!' };
    if (s >= 50) return { rank: 'TRUNG BÌNH', eng: 'GOOD JOB', msg: 'Cố gắng hơn nữa ở lần sau nhé!', emsg: 'Try even harder next time!' };
    return { rank: 'CẦN CỐ GẮNG', eng: 'KEEP TRYING', msg: 'Hãy luyện tập thêm để nhanh tay hơn!', emsg: 'Practice more to be faster!' };
  };

  return (
    <div className="flex flex-col h-full w-full max-w-2xl mx-auto bg-white/95 shadow-2xl overflow-hidden font-sans border-x border-white/20 select-none">
      
      {/* Header */}
      <div className="bg-blue-600 p-3 md:p-4 text-white flex justify-between items-center shadow-lg relative z-20">
        <div className="flex flex-col items-center min-w-[70px] md:min-w-[90px]">
          <span className="text-[9px] md:text-[10px] uppercase font-bold text-blue-200 leading-none">Mục tiêu</span>
          <span className="text-[8px] md:text-[9px] italic text-blue-300 mb-1 leading-none">Target</span>
          <motion.div 
            key={currentTarget}
            initial={{ scale: 0.5, rotate: -20 }}
            animate={isReminderActive ? {
              scale: [1, 1.4, 1.4, 1],
              rotate: [0, -10, 10, 0],
              filter: ["none", "drop-shadow(0 0 8px #fff)", "none"]
            } : { scale: 1, rotate: 0 }}
            className="text-3xl md:text-4xl font-black text-yellow-300 drop-shadow-md"
          >
            {currentTarget.toUpperCase()}
          </motion.div>
        </div>

        <div className="flex flex-col items-center">
          <div className="flex items-center gap-1 text-blue-100 mb-0.5">
            <Timer className="w-3 h-3 md:w-4 md:h-4" />
            <span className="text-[9px] md:text-[10px] uppercase font-bold">Thời gian <i className="text-[8px] md:text-[9px] font-normal">/ Time</i></span>
          </div>
          <div className={`text-xl md:text-2xl font-bold font-mono transition-colors ${timeLeft <= 5 ? 'text-red-400 animate-pulse' : ''}`}>
            {timeLeft}s
          </div>
        </div>

        <div className="flex flex-col items-center min-w-[70px] md:min-w-[90px]">
          <div className="flex items-center gap-1 text-blue-100 mb-0.5">
            <Star className="w-3 h-3 md:w-4 md:h-4" />
            <span className="text-[9px] md:text-[10px] uppercase font-bold">Điểm số <i className="text-[8px] md:text-[9px] font-normal">/ Score</i></span>
          </div>
          <div className="text-xl md:text-2xl font-bold text-green-300">
            {score}
          </div>
        </div>
      </div>

      {/* Play Area */}
      <div className="flex-1 relative bg-[#e0f7fa] overflow-hidden m-2 rounded-2xl border-4 border-cyan-400 shadow-inner" ref={playAreaRef}>
        <AnimatePresence>
          {letters.map((l) => (
            <motion.div
              key={l.id}
              initial={{ scale: 0, opacity: 0 }}
              animate={{ 
                scale: 1, 
                opacity: 1,
                left: l.x,
                top: l.y
              }}
              exit={{ scale: 0, opacity: 0 }}
              onPointerDown={() => handleCatch(l)}
              className={`absolute w-[50px] h-[50px] md:w-[60px] md:h-[60px] ${l.color} ${l.font} border-2 md:border-4 rounded-xl md:rounded-2xl flex items-center justify-center text-2xl md:text-3xl font-bold cursor-pointer shadow-md active:scale-95 transition-transform`}
              style={{ position: 'absolute' }}
            >
              {l.isUppercase ? l.char.toUpperCase() : l.char.toLowerCase()}
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Claw Visual */}
        <motion.div
          animate={{
            height: claw.active ? claw.y : 0,
            left: claw.x,
            opacity: claw.active ? 1 : 0
          }}
          className="absolute top-0 w-1 bg-gray-600 origin-top pointer-events-none z-10"
        >
          <div className="absolute bottom-[-10px] left-[-15px] w-8 h-4 border-4 border-t-0 border-gray-600 rounded-b-full" />
        </motion.div>

        {/* Toast Notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 20, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: -20, x: '-50%' }}
              className={`absolute top-1/2 left-1/2 px-6 py-2 rounded-full font-bold text-xl shadow-xl z-50 pointer-events-none ${
                toast.type === 'success' ? 'bg-green-500 text-white' : 'bg-red-500 text-white'
              }`}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Basket Visual Footer */}
      <div className="h-24 bg-orange-200 border-t-8 border-orange-400 relative flex justify-center items-end pb-2 overflow-hidden">
        <div className="w-48 h-12 bg-amber-800 rounded-b-3xl rounded-t-lg shadow-2xl relative">
          <div className="absolute top-0 left-0 w-full text-center text-[10px] text-amber-200/50 font-bold py-1 uppercase underline decoration-double">
            Giỏ Đựng / Basket
          </div>
          <div className="flex flex-wrap justify-center gap-1 p-2 overflow-hidden max-h-full">
            {collected.slice(-15).map((char, i) => (
              <motion.div 
                key={i} 
                initial={{ y: -20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                className="w-5 h-5 bg-red-500 text-white text-[10px] flex items-center justify-center font-bold rounded shadow-sm"
              >
                {char.toUpperCase()}
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Overlays */}
      <AnimatePresence>
        {gameState === 'START' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 z-50 flex flex-center p-6 text-center text-white"
          >
            <div className="m-auto max-w-md">
              <motion.h1 
                initial={{ y: -50 }} 
                animate={{ y: 0 }}
                className="text-5xl font-black text-yellow-400 mb-2 drop-shadow-glow"
              >
                GẮP NGUYÊN ÂM
              </motion.h1>
              <p className="text-blue-200 font-bold mb-8">Vowel Catcher</p>
              
              <div className="bg-white text-gray-800 p-6 rounded-2xl text-left mb-8 space-y-4 shadow-inner">
                <div className="flex gap-3">
                  <div className="bg-blue-100 text-blue-600 w-8 h-8 rounded-full flex items-center justify-center font-bold shrink-0">1</div>
                  <div>
                    <p className="text-sm font-bold">Quan sát <strong>Chữ Mục tiêu</strong> ở góc trên trái.</p>
                    <p className="text-[11px] text-gray-500 italic">Look at the Target Letter in the top left corner.</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <div className="bg-blue-100 text-blue-600 w-8 h-8 rounded-full flex items-center justify-center font-bold shrink-0">2</div>
                  <div>
                    <p className="text-sm font-bold">Chạm vào đúng chữ cái đó đang bay để gắp vào giỏ.</p>
                    <p className="text-[11px] text-gray-500 italic">Tap the correct flying letter to catch it in the basket.</p>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-100">
                  <p className="text-red-500 text-xs font-bold">* Lưu ý: Gắp sai sẽ bị trừ điểm!</p>
                  <p className="text-[10px] text-red-400 italic">Note: Catching the wrong letter will deduct points!</p>
                </div>
              </div>

              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={handleStart}
                className="bg-green-500 hover:bg-green-600 text-white font-black py-4 px-12 rounded-full text-2xl shadow-lg flex items-center gap-3 mx-auto"
              >
                <Play className="fill-current" /> BẮT ĐẦU
              </motion.button>
            </div>
          </motion.div>
        )}

        {gameState === 'END' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 bg-black/90 z-50 flex flex-center p-6 text-center text-white"
          >
            <div className="m-auto w-full max-w-sm">
              <Trophy className="w-16 h-16 md:w-20 md:h-20 text-yellow-400 mx-auto mb-4 animate-bounce" />
              <h2 className="text-3xl md:text-4xl font-black mb-1">HẾT GIỜ!</h2>
              <p className="text-xs md:text-sm italic text-blue-300 mb-4">TIME'S UP!</p>
              
              <div className="bg-white/10 p-5 rounded-2xl mb-6 shadow-xl border border-white/5">
                <div className="text-4xl md:text-6xl font-black text-green-400 mb-2 drop-shadow-lg leading-none">
                  {score}
                </div>
                <p className="text-[10px] uppercase font-bold tracking-widest text-gray-400 mb-4">Điểm của bạn <i className="font-normal">/ Your Score</i></p>
                
                <div className="pt-4 border-t border-white/10">
                  <h3 className="text-xl md:text-2xl font-bold text-yellow-300 leading-tight">
                    {getScoreRating(score).rank}
                  </h3>
                  <p className="text-[10px] italic text-yellow-500 mb-3 uppercase tracking-tighter">
                    {getScoreRating(score).eng}
                  </p>
                  <p className="text-sm font-medium text-white px-2">
                    {getScoreRating(score).msg}
                    <br />
                    <i className="text-xs text-gray-400">{getScoreRating(score).emsg}</i>
                  </p>
                </div>
              </div>

              <div className="bg-white/5 p-3 rounded-xl mb-8">
                <p className="text-[10px] uppercase font-bold text-gray-500 mb-2 tracking-tighter">Số chữ cái gắp được: {collected.length} <i className="font-normal">/ Collected</i></p>
                <div className="flex flex-wrap justify-center gap-1.5 max-h-24 overflow-y-auto">
                  {collected.map((c, i) => (
                    <div key={i} className="bg-white text-gray-900 font-bold w-6 h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs shadow-md">
                      {c.toUpperCase()}
                    </div>
                  ))}
                  {collected.length === 0 && <span className="text-gray-500 italic text-xs">Trống / Empty</span>}
                </div>
              </div>

              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={handleStart}
                className="bg-blue-500 hover:bg-blue-600 text-white font-black py-3 px-10 rounded-full text-lg md:text-xl shadow-lg flex items-center gap-3 mx-auto"
              >
                <RotateCcw className="w-5 h-5" /> CHƠI LẠI <i className="text-sm font-normal">/ REPLAY</i>
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
