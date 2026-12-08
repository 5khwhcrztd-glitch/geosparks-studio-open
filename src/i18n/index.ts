// 研迹 · i18n 核心：语言切换 + 课题本地化合并
// 2026-11-03 为对接哈佛 LabXchange（国际科研学习社区）而建。
// 设计原则：
//   1. 中文是主数据（topics.json），英文是覆盖层（topicsEn.ts），按 id 叠加、缺省回退中文；
//   2. 语言偏好存 Taro Storage，跨页面/跨设备（同账号）生效；
//   3. 所有页面统一用 useLang() 的 t() 取文案，杜绝散落硬编码。

import { useCallback, useEffect, useState } from 'react';
import Taro from '@tarojs/taro';
import { strings, fill, fill2, type Lang } from './strings';
import { topicsEn } from './topicsEn';

const LANG_KEY = 'yj_lang';
let cachedLang: Lang | null = null;

export function getLangSync(): Lang {
  if (cachedLang) return cachedLang;
  try {
    cachedLang = Taro.getStorageSync(LANG_KEY) === 'en' ? 'en' : 'zh';
  } catch {
    cachedLang = 'zh';
  }
  return cachedLang;
}

// ---------------------------------------------------------------------------
// 模块级共享语言状态 + 订阅通知：所有 useLang() 使用者同源同帧更新。
// （修复：原先每个组件各自 useState，切换只改按钮自己那一份，页面无反应）
// ---------------------------------------------------------------------------
type LangListener = (lang: Lang) => void;
const listeners = new Set<LangListener>();

export function setLang(lang: Lang) {
  cachedLang = lang;
  try {
    Taro.setStorageSync(LANG_KEY, lang);
  } catch {
    // 存储失败不致命：仅本次会话内生效
  }
  listeners.forEach(fn => {
    try { fn(lang); } catch { /* 单个订阅者异常不影响其他 */ }
  });
}

export function useLang() {
  const [lang, setLangState] = useState<Lang>(getLangSync());

  // 订阅全局语言变更；卸载时退订
  useEffect(() => {
    const fn: LangListener = (l) => setLangState(l);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);

  // 组件重新挂载时对齐全局当前值（跨页切换语言后返回本页不串状态）
  useEffect(() => {
    const cur = getLangSync();
    if (cur !== lang) setLangState(cur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = useCallback(() => {
    setLang(getLangSync() === 'zh' ? 'en' : 'zh');
  }, []);

  const t = useCallback((key: keyof typeof strings.zh) => strings[lang][key] ?? String(key), [lang]);

  return { lang, toggle, t };
}

type LocalizedTopic = Record<string, any>;

/**
 * 按当前语言本地化课题对象。
 * 英文覆盖层按 topic.id + step.stepId 叠加，缺英文的字段自动回退中文。
 * 覆盖范围：标题/方向/难度/简介（含 description 别名）/分类/导师 —— 保证
 * 课题大厅、采购清单、市集等任何展示课题的页面在 EN 模式下无中文残留。
 */
export function localizeTopic(topic: LocalizedTopic | null | undefined, lang: Lang): LocalizedTopic | null | undefined {
  if (!topic || lang === 'zh') return topic;
  const en = topicsEn[topic.id];
  if (!en) return topic;
  const enMentor = 'GeoSparks Research Group (Pilot)';
  return {
    ...topic,
    title: en.title || topic.title,
    direction: en.direction || topic.direction,
    difficulty: en.difficulty || topic.difficulty,
    summary: en.summary || topic.summary,
    description: en.summary || topic.description,
    category: en.direction || topic.category,
    mentor: topic.mentor ? enMentor : topic.mentor,
    children: (topic.children || []).map((c: any) => {
      const e = en.children?.[c.stepId];
      return e ? { ...c, title: e.title || c.title, desc: e.desc || c.desc } : c;
    })
  };
}

/**
 * 本地化整个课题列表（选择大厅用）。
 */
export function localizeTopics(list: LocalizedTopic[] | null | undefined, lang: Lang): LocalizedTopic[] {
  if (!Array.isArray(list)) return [];
  return list.map(t => localizeTopic(t, lang) || t);
}

export { fill, fill2 };
