#!/bin/bash
# 上传前双击这个：把微信开发者工具切回生产包（dist-weapp）
# 生产包 = 12 页，不含演示舱 / 指挥舱 / dev-login，只有这个可以上传
cd "$(dirname "$0")/.." || exit 1
echo "================================"
echo "  研迹 · 切回生产包"
echo "================================"
echo
node scripts/use-target.js prod
echo
echo "✅ 现在可以在开发者工具里点「上传」了。"
echo
read -r -p "按回车关闭…" _
