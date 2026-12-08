<script setup lang="ts">
// 子页第一行左侧的"首页"面包屑：与首页列表视图的导航同款——
// 首页按钮 + 当前位置绿色高亮，点击回整理首页（重置钻取状态）
import { HomeOutlined } from "@ant-design/icons-vue";
import { useRouter } from "vue-router";
import { useAppData } from "@/util/useAppData";

defineProps<{ title: string }>();
const router = useRouter();
const { goOrganizerHome } = useAppData();
const goHome = () => {
  goOrganizerHome();
  router.push("/");
};
</script>

<template>
  <div class="home-crumb">
    <button class="ui-btn" type="button" :title="$t('organizerHome')" @click="goHome">
      <HomeOutlined />
      <span class="home-btn-text">{{ $t("organizerHome") }}</span>
    </button>
    <span class="navigator-current">{{ title }}</span>
  </div>
</template>

<style scoped>
.home-crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
</style>
