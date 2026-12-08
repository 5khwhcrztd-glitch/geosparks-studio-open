#!/bin/bash
# 取消研迹后端开机自启动（双击运行）
PLIST="$HOME/Library/LaunchAgents/com.yanji.backend.plist"
if [ -f "$PLIST" ]; then
  launchctl unload "$PLIST" 2>/dev/null
  rm -f "$PLIST"
  echo "✅ 已取消开机自启动。需要时可用「①启动研迹后端」手动启动。"
else
  echo "尚未安装开机自启动，无需操作。"
fi
read -n 1 -s -r -p "按任意键关闭窗口..."
