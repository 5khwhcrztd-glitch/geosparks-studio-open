// ============================================================================
// 演示兜底 · 生产构建用的空实现
//
// config/index.js 里，生产构建会把 `@demo-fallback` 指向这个文件。
// 它没有任何 import、没有任何数据，所以生产包里不会多出 1 字节演示内容。
// 接口形状必须与 ./fixtures.ts 完全一致，否则换构建会编译不过（这是故意的：
// 两个文件形状不一致时，宁可构建失败，也不要运行时才炸）。
// ============================================================================

export const demoTopics: any[] = []
export const demoExperts: any[] = []
export const demoWorks: any[] = []
export const demoVideos: any[] = []
export const demoBanners: any[] = []
export const demoComments: any[] = []
// 代理佣金后台演示数据：生产构建里恒为空（见 ./fixtures.ts）
export const demoAgentMe: any = null
export const demoAgentOverview: any = null
export const demoAgentLedger: any[] = []
export const demoAgentCustomers: any[] = []
export const demoAgentLeads: any[] = []
