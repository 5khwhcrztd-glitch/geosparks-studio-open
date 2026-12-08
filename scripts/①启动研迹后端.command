#!/bin/bash
# 研迹后端一键启动（双击运行）
# 作用：自动停掉旧进程 → 后台启动最新后端 → 验证端口 → 显示结果
# 日志位置：本项目根目录 backend.log

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT=10087
LOG="$PROJECT_DIR/backend.log"

# 1. 找 node：优先系统 PATH，其次 WorkBuddy 内置
NODE_BIN="$(command -v node)"
if [ -z "$NODE_BIN" ]; then
  NODE_BIN="$HOME/.workbuddy/binaries/node/versions/22.22.2-6/bin/node"
fi

echo "=============================================="
echo "  研迹后端启动器（双击版）"
echo "  项目目录: $PROJECT_DIR"
echo "  Node:     $NODE_BIN"
echo "=============================================="

# 2. 若端口被占用，先停旧进程
OLD_PIDS=$(lsof -ti tcp:$PORT 2>/dev/null)
if [ -n "$OLD_PIDS" ]; then
  echo ">> 发现旧进程 (PID: $OLD_PIDS)，先停止..."
  echo "$OLD_PIDS" | xargs kill 2>/dev/null
  sleep 1
fi

# 3. 后台启动
#
# ⚠️ 下面三个开关是"演示模式"用的，现阶段全靠它们让链路跑通：
#     ALLOW_DEV_TOOLS=1  允许 dev-login（演示舱第 1 步就是它；不开就是 404，演示当场挂住）
#     ALLOW_MOCK_PAY=1   允许 /order/:id/pay 直接标记已支付（还没接微信支付）
#     UGC_ENABLED=1      允许 POST /api/videos 投稿（还没接内容安全）
#
# 🚀 上线前必做：把这三行删掉（或置 0），并且 NODE_ENV 改成 production。
#    生产环境里 NODE_ENV=production 会自动强制关掉 dev-login 与模拟支付，
#    但别指望这层保险 —— 开关本身就该摘掉。
export NODE_ENV=development
export ALLOW_DEV_TOOLS=1
export ALLOW_MOCK_PAY=1
export UGC_ENABLED=1

echo ""
echo ">> 启动后端（端口 $PORT，演示模式：快捷登录 / 模拟支付 / 投稿 均开启）..."
cd "$PROJECT_DIR" || exit 1
nohup "$NODE_BIN" backend/server.js > "$LOG" 2>&1 &
sleep 2

# 4. 验证
if lsof -ti tcp:$PORT >/dev/null 2>&1; then
  echo ""
  echo "✅ 启动成功！后端已在端口 $PORT 运行（关掉这个窗口不影响运行）"
  echo "   日志文件：$LOG"
else
  echo ""
  echo "❌ 启动失败，请把日志发给助手排查：$LOG"
  echo "--------- 最近日志 ---------"
  tail -20 "$LOG" 2>/dev/null
fi
echo ""
read -n 1 -s -r -p "按任意键关闭窗口..."
