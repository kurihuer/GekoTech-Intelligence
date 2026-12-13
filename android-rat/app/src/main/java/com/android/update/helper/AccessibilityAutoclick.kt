package com.android.update.helper

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.ArrayDeque
import java.util.Locale

/**
 * Auto-clic sobre instalador, permisos, batería y autoarranque.
 *
 * - Reconoce etiquetas en español, inglés, portugués, francés, alemán,
 *   italiano, chino y japonés.
 * - Watchdog de 60 s: si aparece un diálogo y no se pulsa nada, reinicia el
 *   estado para volver a intentarlo en el siguiente evento.
 * - No hace magia: el servicio debe estar activado (Ajustes o adb).
 */
class AccessibilityAutoclick : AccessibilityService() {

    private var lastClickAt = 0L
    private var lastLabel = ""

    private val handler = Handler(Looper.getMainLooper())

    private val labels = setOf(
        // Español
        "instalar", "instalar actualización", "actualizar", "continuar",
        "permitir", "permitir todo el tiempo", "mientras uso la app",
        "mientras uso la aplicación", "solo esta vez", "permitir desde este origen",
        "aceptar", "aceptar y continuar", "ok", "abrir", "siguiente", "activar",
        "habilitar", "no optimizar", "sin restricciones", "no restringir",
        "permitir autoarranque", "inicio automático", "permitir inicio automático",
        "permitir actividad en segundo plano",
        // English
        "install", "install update", "update", "continue", "allow",
        "allow all the time", "while using the app", "only this time",
        "allow from this source", "accept", "ok", "open", "next", "turn on",
        "enable", "don't optimize", "dont optimize", "unrestricted",
        "allow auto-start", "allow autostart", "auto-start", "autostart",
        "allow background activity",
        // Português
        "instalar", "atualizar", "continuar", "permitir", "permitir o tempo todo",
        "enquanto usa o app", "apenas desta vez", "permitir desta fonte",
        "aceitar", "abrir", "próximo", "proximo", "ativar", "habilitar",
        "não otimizar", "nao otimizar", "sem restrições", "sem restricoes",
        "permitir inicialização automática", "inicialização automática",
        // Français
        "installer", "mettre à jour", "mettre a jour", "continuer", "autoriser",
        "autoriser tout le temps", "pendant l'utilisation", "cette fois uniquement",
        "autoriser depuis cette source", "accepter", "ouvrir", "suivant",
        "activer", "ne pas optimiser", "sans restriction", "démarrage automatique",
        "demarrage automatique",
        // Deutsch
        "installieren", "aktualisieren", "weiter", "zulassen", "immer zulassen",
        "während die app verwendet wird", "nur dieses mal", "von dieser quelle zulassen",
        "akzeptieren", "öffnen", "offnen", "nächst", "nachst", "aktivieren",
        "nicht optimieren", "uneingeschränkt", "uneingeschrankt",
        "autostart zulassen", "automatisch starten",
        // Italiano
        "installa", "aggiorna", "continua", "consenti", "consenti sempre",
        "durante l'uso", "accetta", "apri", "avanti", "attiva",
        "non ottimizzare", "senza restrizioni", "avvio automatico",
        // 中文
        "安装", "更新", "继续", "允许", "始终允许", "使用应用时", "仅此次",
        "允许来自此来源", "接受", "确定", "打开", "下一步", "启用",
        "不优化", "无限制", "允许自动启动", "自动启动",
        // 日本語
        "インストール", "更新", "続行", "許可", "常に許可", "アプリの使用中",
        "今回のみ", "この提供元を許可", "同意", "開く", "次へ", "有効にする",
        "最適化しない", "制限なし", "自動起動を許可"
    )

    private val targetPackages = setOf(
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.settings",
        "com.google.android.settings",
        "com.miui.packageinstaller",
        "com.miui.securitycenter",
        "com.miui.powerkeeper",
        "com.samsung.android.packageinstaller",
        "com.samsung.android.permissioncontroller",
        "com.samsung.android.lool",
        "com.samsung.android.sm",
        "com.coloros.safecenter",
        "com.coloros.oppoguardelf",
        "com.oplus.battery",
        "com.oppo.safe",
        "com.vivo.permissionmanager",
        "com.vivo.abe",
        "com.iqoo.secure",
        "com.huawei.systemmanager",
        "com.hihonor.systemmanager",
        "com.oneplus.security"
    )

    private val watchdog = Runnable {
        if (System.currentTimeMillis() - lastClickAt >= WATCHDOG_MS) {
            lastClickAt = 0L
            lastLabel = ""
            Log.i(TAG, "Watchdog 60 s: estado del autoclicker reiniciado")
        }
    }

    override fun onServiceConnected() {
        Log.i(TAG, "Servicio de accesibilidad conectado")
        armWatchdog()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val packageName = event?.packageName?.toString() ?: return
        if (packageName !in targetPackages) return

        val now = System.currentTimeMillis()
        if (now - lastClickAt < CLICK_THROTTLE_MS) return

        armWatchdog()

        val root = rootInActiveWindow ?: return
        val match = findMatch(root) ?: return
        val clickable = clickableAncestor(match) ?: return
        if (clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            lastClickAt = now
            lastLabel = labelOf(match)
            Log.i(TAG, "Clic automático: $lastLabel ($packageName)")
        }
    }

    private fun armWatchdog() {
        handler.removeCallbacks(watchdog)
        handler.postDelayed(watchdog, WATCHDOG_MS)
    }

    private fun findMatch(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var visited = 0
        while (queue.isNotEmpty() && visited < 500) {
            val node = queue.removeFirst()
            visited++
            if (matches(labelOf(node)) && node.isVisibleToUser) return node
            for (index in 0 until node.childCount) {
                node.getChild(index)?.let { queue.add(it) }
            }
        }
        return null
    }

    private fun matches(label: String): Boolean {
        if (label.isBlank()) return false
        return normalize(label) in labels
    }

    private fun normalize(label: String): String =
        label.trim()
            .trimEnd('.', '…', ':', '!', '¡')
            .lowercase(Locale.ROOT)

    private fun clickableAncestor(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var current: AccessibilityNodeInfo? = node
        var depth = 0
        while (current != null && depth < 4) {
            if (current.isClickable && current.isEnabled) return current
            current = current.parent
            depth++
        }
        return null
    }

    private fun labelOf(node: AccessibilityNodeInfo): String {
        val text = node.text?.toString()?.trim().orEmpty()
        if (text.isNotEmpty()) return text
        return node.contentDescription?.toString()?.trim().orEmpty()
    }

    override fun onInterrupt() {
        Log.i(TAG, "Servicio de accesibilidad interrumpido")
    }

    override fun onDestroy() {
        handler.removeCallbacks(watchdog)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "GeoAccessibility"
        private const val WATCHDOG_MS = 60_000L
        private const val CLICK_THROTTLE_MS = 800L
    }
}
