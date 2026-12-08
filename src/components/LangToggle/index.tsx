import React from 'react';
import { View, Text } from '@tarojs/components';
import { useLang, setLang } from '../../i18n';
import './index.scss';

// ---------------------------------------------------------------------------
// 中/EN 语言切换（共享组件）：分段滑块式设计，直接点选目标语言
// 首页与造物顶栏均挂载，偏好本地持久化，全局同步刷新
// ---------------------------------------------------------------------------
export default function LangToggle() {
  const { lang } = useLang();
  return (
    <View className='lang-toggle'>
      <Text
        className={`lang-opt ${lang === 'zh' ? 'on' : ''}`}
        onClick={() => setLang('zh')}
      >中</Text>
      <Text
        className={`lang-opt ${lang === 'en' ? 'on' : ''}`}
        onClick={() => setLang('en')}
      >EN</Text>
    </View>
  );
}
