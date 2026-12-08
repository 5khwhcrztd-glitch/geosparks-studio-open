#!/bin/bash
# 停止研迹后端（双击运行）
PORT=10087
PIDS=$(lsof -ti tcp:$PORT 2>/dev/null)
if [ -n "$PIDS" ]; then
  echo "$PIDS" | xargs kill 2>/dev/null
  echo "✅ 已停止后端进程 (PID: $PIDS)"
else
  echo "后端当前没有在运行。"
fi
read -n 1 -s -r -p "按任意键关闭窗口..."
