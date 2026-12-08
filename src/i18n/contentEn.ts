// 研迹 · 演示数据英文覆盖层（2026-11-03 系统全量英化）
// 原则：中文主数据不动（backend/content/*.json 与 mock/indexData.ts），
// 这里按数据 id 叠加英文，缺省回退中文。仅覆盖"演示种子数据"；
// 用户自己发布/提交的内容（视频、留言、档案）保持原文，不做机器翻译。

import type { Lang } from './strings';

// —— 首页实验影像（scienceVideoFeed / backend content/videos.json 种子 id 1-5）——
export const videosEn: Record<number, { categoryName?: string; title?: string; author?: string }> = {
  1: {
    categoryName: '🤖 Robotics & AI',
    title: 'Embodied Inspection Robot Chassis: Build & Edge-NN Flashing in Practice',
    author: '@Demo Maker'
  },
  2: {
    categoryName: '🧬 Life Science',
    title: 'Lab Build & Field Test of a Micro Edge-Computing Water-Quality Inspector',
    author: '@Demo Maker'
  },
  3: {
    categoryName: '🌍 Earth Data',
    title: 'Full Build Log: Offline Hazard Terminal on NASA 30m DEM',
    author: '@Demo Maker'
  },
  4: {
    categoryName: '🚀 Deep Space',
    title: 'Key Technologies of Reusable Rocket Landing & Recovery',
    author: '@Demo Maker'
  },
  5: {
    categoryName: '🎨 Digital Arts',
    title: 'A New-Generation Digital-Art Pendant on Programmable E-ink & MCU',
    author: '@Demo Maker'
  }
};

// —— 实验者说留言墙（initialComments / backend content/comments.json id 1-4）——
export const commentsEn: Record<number, { user?: string; text?: string }> = {
  1: { user: 'Kevin the Trailblazer', text: 'The PID tuning walkthrough on the robot chassis was superb — it took me three tries to kill the steering jitter.' },
  2: { user: 'Storm Rising', text: 'After completing a topic, can I export the source-code document for a software copyright application?' },
  3: { user: 'Momo Loves Stars', text: 'Day 9 of the seed germination experiment: the dark-group sprouts are nearly twice as tall as the light group. What a surprise!' },
  4: { user: 'Circuit Bei', text: 'The AI mentor was helping me debug wiring at midnight — my mom thought I was chatting with a real teacher.' }
};

// —— 市集演示橱窗（marketplace makerProducts id 301-303）——
export const makerProductsEn: Record<number, { title?: string; author?: string; category?: string; priceType?: string; peerReview?: string }> = {
  301: {
    title: 'Mountain Hazard Warning Terminal on NASA DEM Offline Algorithms (demo)',
    author: 'Demo Student A (fictional)',
    category: 'Earth Big Data / IoT',
    priceType: 'Open to patent licensing / volume-production talks',
    peerReview: 'Demo data'
  },
  302: {
    title: 'Micro Edge-AI Water-Quality Multi-Parameter Inspector for White Shrimp Farming (demo)',
    author: 'Demo Student B (fictional)',
    category: 'Edge AI / Modern Agriculture',
    priceType: 'Open to tech transfer / demo-farm procurement',
    peerReview: 'Demo data'
  },
  303: {
    title: 'Youth Sci-Tech Peer Review SBT Algorithm: Dual-Blind Evidence Model Licensing',
    author: 'Demo Student C (fictional)',
    category: 'Blockchain / SBT',
    priceType: 'Open to algorithm licensing / competition platform integration',
    peerReview: 'Demo data'
  }
};

// —— 已认证成果作者脱敏昵称（后端返回「学员009 / 匿名学员」）——
export function localizeMarketAuthor(author: string | undefined, lang: Lang): string {
  if (!author || lang !== 'en') return author || '';
  if (author.startsWith('学员')) return 'Student ' + author.slice(2);
  if (author === '匿名学员') return 'Anonymous student';
  return author;
}
