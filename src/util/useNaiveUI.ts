import {computed, reactive, watchEffect} from "vue";
import {darkTheme, enUS, type GlobalThemeOverrides, useOsTheme, zhCN} from "naive-ui";
import {useSettingStore} from "@/store/settingStore";
import theme from "tailwindcss/defaultTheme";
import {getSystemTheme} from "@/util/appUtil";

export const useNaiveUI = () => {
    let settingStore = useSettingStore();
    let naiveLocale = computed(() => {
        return settingStore.language === "zh" ? zhCN : enUS;
    })
    let fontSize = computed(() => settingStore.fontSize + "px");
    const themeOverrides: GlobalThemeOverrides = reactive({
        common: {
            fontSizeSmall: fontSize,
            fontSize: fontSize,
            fontSizeLarge: fontSize,
            fontSizeHuge: fontSize,
            fontSizeMedium: fontSize,
            fontSizeTiny: fontSize,
            fontSizeMini: fontSize,
        },
        InternalSelectMenu: {
            optionHeightMedium: "28px",
        }
    })
    darkTheme.common.popoverColor = "var(--bg-color)";
    let theme = computed(() => getSystemTheme() === "dark" ? darkTheme : null);
    // 主色接管：naive-ui 默认绿 #18a058 与项目 accent 族不一致，
    // 按明暗主题同步为统一 accent（亮色 #10a37f / 暗色 #34d399），圆角对齐 ui- 库 7px 规格
    watchEffect(() => {
        const dark = getSystemTheme() === "dark";
        const c = themeOverrides.common!;
        if (dark) {
            c.primaryColor = "#34d399";
            c.primaryColorHover = "#6ee7b7";
            c.primaryColorPressed = "#10b981";
            c.primaryColorSuppl = "#34d399";
        } else {
            c.primaryColor = "#10a37f";
            c.primaryColorHover = "#2eb891";
            c.primaryColorPressed = "#0d946f";
            c.primaryColorSuppl = "#10a37f";
        }
        c.borderRadius = "7px";
        c.borderRadiusSmall = "6px";
        c.errorColor = "#d03050";
        c.errorColorHover = "#e04868";
        c.errorColorPressed = "#b62a46";
        c.errorColorSuppl = "#d03050";
    });
    return {
        naiveLocale,
        themeOverrides,
        theme
    }
}