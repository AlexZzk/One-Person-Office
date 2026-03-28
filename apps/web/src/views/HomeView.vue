<template>
  <el-container style="height: 100vh;">
    <el-main style="display: flex; align-items: center; justify-content: center;">
      <el-result
        title="ClawOffice"
        sub-title="虚拟公司平台 - 骨架已就绪，Phase E1 开发中"
      >
        <template #icon>
          <el-icon style="font-size: 80px; color: #409EFF;"><OfficeBuilding /></el-icon>
        </template>
        <template #extra>
          <el-tag type="success">gateway-service</el-tag>
          <el-tag type="success" style="margin-left: 8px;">employee-service</el-tag>
          <el-tag type="success" style="margin-left: 8px;">worker-engine</el-tag>
        </template>
      </el-result>
    </el-main>
  </el-container>
</template>

<script setup lang="ts">
import { OfficeBuilding } from '@element-plus/icons-vue'
</script>
