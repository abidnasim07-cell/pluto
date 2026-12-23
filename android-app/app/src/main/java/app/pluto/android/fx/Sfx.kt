package app.pluto.android.fx

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.annotation.RawRes
import androidx.compose.runtime.staticCompositionLocalOf
import app.pluto.android.R
import app.pluto.android.data.Prefs
import java.util.concurrent.ConcurrentHashMap

/** The app's sounds. Each one means one thing, and all share the same D major family. */
enum class Sound(@param:RawRes val res: Int) {
    Tap(R.raw.tap), Key(R.raw.key), Back(R.raw.back), Select(R.raw.select), Shutter(R.raw.shutter),
    Attach(R.raw.attach), Launch(R.raw.launch), Added(R.raw.added), Approved(R.raw.approved),
    Money(R.raw.money), Error(R.raw.error), Refresh(R.raw.refresh),
}

enum class Buzz { Tick, Click, Thud, Success, Warn }

/**
 * Plays sounds and touch feedback together. Sounds use the system-sound channel, so a phone on
 * silent stays silent, and both can be turned off in the app.
 */
class Sfx(context: Context, private val prefs: Prefs) {
    private val pool = SoundPool.Builder().setMaxStreams(5).setAudioAttributes(
        AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
    ).build()
    private val ready = ConcurrentHashMap.newKeySet<Int>()
    private val ids: Map<Sound, Int>
    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= 31)
        context.getSystemService(VibratorManager::class.java)?.defaultVibrator
    else @Suppress("DEPRECATION") (context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator)

    init {
        pool.setOnLoadCompleteListener { _, id, status -> if (status == 0) ready += id }
        ids = Sound.entries.associateWith { pool.load(context, it.res, 1) }
    }

    /** [rate] shifts the pitch: 1.0 is as recorded. */
    fun play(sound: Sound, buzz: Buzz? = null, rate: Float = 1f, volume: Float = 1f) {
        if (prefs.sound.value) ids[sound]?.takeIf { it in ready }?.let { pool.play(it, volume, volume, 1, 0, rate) }
        if (buzz != null) buzz(buzz)
    }

    fun buzz(b: Buzz) {
        val v = vibrator ?: return
        if (!prefs.haptics.value || !v.hasVibrator()) return
        val effect = if (Build.VERSION.SDK_INT >= 29) when (b) {
            Buzz.Tick -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
            Buzz.Click -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK)
            Buzz.Thud -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK)
            Buzz.Success -> VibrationEffect.createWaveform(longArrayOf(0, 18, 70, 18, 70, 40), intArrayOf(0, 90, 0, 140, 0, 230), -1)
            Buzz.Warn -> VibrationEffect.createWaveform(longArrayOf(0, 40, 60, 40), intArrayOf(0, 200, 0, 200), -1)
        } else VibrationEffect.createOneShot(
            when (b) { Buzz.Tick -> 8L; Buzz.Click -> 12L; Buzz.Thud -> 22L; else -> 45L },
            VibrationEffect.DEFAULT_AMPLITUDE,
        )
        runCatching { v.vibrate(effect) }
    }

    /** Keypad notes climb a scale, so typing an amount plays a little tune of its own. */
    fun key(key: Char) = when (key) {
        '<' -> play(Sound.Back, Buzz.Tick)
        '.' -> play(Sound.Key, Buzz.Tick, rate = 0.75f)
        else -> play(Sound.Key, Buzz.Tick, rate = SCALE[key - '0'])
    }

    private companion object {
        /** Semitones 0 2 4 7 9 12 14 16 19 21 (major pentatonic) over D. */
        val SCALE = FloatArray(10) { i ->
            val semis = intArrayOf(-5, 0, 2, 4, 7, 9, 12, 14, 16, 19)[i]
            Math.pow(2.0, semis / 12.0).toFloat().coerceIn(0.5f, 2f)
        }
    }
}

val LocalSfx = staticCompositionLocalOf<Sfx> { error("No Sfx") }
