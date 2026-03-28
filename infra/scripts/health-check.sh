#!/bin/bash
# 检查所有服务健康状态

SERVICES=(
  "gateway-service|http://localhost:8080/health"
  "employee-service|http://localhost:8081/health"
  "worker-engine|http://localhost:8082/health"
)

ALL_OK=true

echo ""
echo "ClawOffice 服务健康检查"
echo "─────────────────────────────"

for entry in "${SERVICES[@]}"; do
  name="${entry%%|*}"
  url="${entry##*|}"
  if curl -sf "$url" > /dev/null 2>&1; then
    echo "  ✅ $name"
  else
    echo "  ❌ $name  ($url 无响应)"
    ALL_OK=false
  fi
done

echo "─────────────────────────────"
if $ALL_OK; then
  echo "  所有服务正常运行"
else
  echo "  存在异常服务，请检查日志"
fi
echo ""
