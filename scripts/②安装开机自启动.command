#!/bin/bash
# 研迹后端开机自启动 —— 双击安装一次，以后开机自动运行，永远不用手动启动
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST="$PLIST_DIR/com.yanji.backend.plist"

NODE_BIN="$(command -v node)"
if [ -z "$NODE_BIN" ]; then
  NODE_BIN="$HOME/.workbuddy/binaries/node/versions/22.22.2-6/bin/node"
fi

echo ">> 正在安装研迹后端开机自启动..."
mkdir -p "$PLIST_DIR"

# 关于演示开关放哪：**放 backend/.env，不要放这个 plist**
#   试过在 plist 里加 <key>EnvironmentVariables</key>，本机 macOS 的 launchd 会直接报
#   "Load failed: 5: Input/output error" 拒绝加载（plutil 校验却是 OK 的，很容易查错方向）。
#   现在的做法：plist 只负责"拉起进程"，开关写在 backend/.env 里，
#   server.js 会读它（已有的环境变量优先，不会覆盖）。
#   🚀 上线前：删掉 backend/.env 里的「演示模式开关」那一节。

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.yanji.backend</string>
    <key>ProgramArguments</key>
    <array>
        <string>$NODE_BIN</string>
        <string>backend/server.js</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$PROJECT_DIR</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>$PROJECT_DIR/backend.log</string>
    <key>StandardErrorPath</key>
    <string>$PROJECT_DIR/backend.log</string>
</dict>
</plist>
EOF

# 卸载旧配置（若有）再加载
#
# 这里的重试不是保险起见，是必需的：`launchctl bootout` 之后 job 不是立刻消失，
# 紧接着 load 会报 "Load failed: 5: Input/output error"（文件本身没问题，plutil 校验是 OK 的），
# 等一两秒再 load 就正常。所以：先等 job 真的消失，再 load，失败就重试。
launchctl bootout "gui/$(id -u)/com.yanji.backend" 2>/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do
  launchctl print "gui/$(id -u)/com.yanji.backend" >/dev/null 2>&1 || break
  sleep 0.5
done

LOADED=0
for i in 1 2 3; do
  if launchctl load -w "$PLIST" 2>/dev/null; then LOADED=1; break; fi
  sleep 2
done
sleep 2

if lsof -ti tcp:10087 >/dev/null 2>&1; then
  echo ""
  echo "✅ 安装成功！以后每次开机/重启，研迹后端都会自动启动。"
  echo "   如果进程意外退出，系统还会自动拉起来（KeepAlive）。"
  echo "   日志：$PROJECT_DIR/backend.log"
  echo "   想取消自启动：双击 scripts/⑤取消开机自启动.command"
else
  echo ""
  echo "⚠️ 已写入自启动配置，但本次启动未检测到端口，重新登录后会生效。"
fi
echo ""
read -n 1 -s -r -p "按任意键关闭窗口..."
