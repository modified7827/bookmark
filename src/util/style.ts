import {useSettingStore} from "@/store/settingStore";
import {computed} from "vue";

export const contentMaxHeightAndWidth = computed(() => {
    let settingStore = useSettingStore();
    let styles = [`${settingStore.fixedHeight ? "" : "max-"}height: calc(600px - 4rem)`];
    return styles.join(";");
})