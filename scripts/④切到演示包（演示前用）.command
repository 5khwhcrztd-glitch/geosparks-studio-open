#!/bin/bash
# 演示前双击这个：把微信开发者工具切到演示包（dist-weapp-demo）
# 演示包 = 14 页，带「全流程演示舱 / 内部指挥舱 / 一键切身份」
cd "$(dirname "$0")/.." || exit 1
echo "================================"
echo "  研迹 · 切到演示包"
echo "================================"
echo
node scripts/use-target.js demo
echo
echo "⚠️  演示包永远不要上传微信后台。"
echo "   上传前记得双击「④切回生产包（上传前用）.command」。"
echo
read -r -p "按回车关闭…" _
