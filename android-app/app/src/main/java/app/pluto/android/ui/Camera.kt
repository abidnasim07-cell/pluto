package app.pluto.android.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.view.CameraController
import androidx.camera.view.LifecycleCameraController
import androidx.camera.view.PreviewView
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FlashOff
import androidx.compose.material.icons.rounded.FlashOn
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.pluto.android.fx.Buzz
import app.pluto.android.fx.LocalSfx
import app.pluto.android.fx.Sound
import kotlinx.coroutines.launch
import java.io.File

/** The app's own camera: opens instantly, framed for a receipt, with a torch for dim restaurants. */
@Composable
fun CameraScreen(onClose: () -> Unit, onShot: (Uri) -> Unit, onGallery: () -> Unit) {
    val ctx = LocalContext.current
    var allowed by remember { mutableStateOf(ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }
    var asked by remember { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = it; asked = true }
    LaunchedEffect(Unit) { if (!allowed) ask.launch(Manifest.permission.CAMERA) }
    BackHandler(onBack = onClose)
    Box(Modifier.fillMaxSize().background(Color(0xFF06080F))) {
        if (allowed) Finder(onShot, onGallery)
        else if (asked) Column(Modifier.align(Alignment.Center).padding(32.dp).widthIn(max = 400.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
            Text("Pluto can't see your receipt", style = Type.title, color = Color.White, textAlign = TextAlign.Center)
            Text("Allow the camera in your phone's settings, or choose a photo you already have.", style = Type.body, color = Color(0xFFC3CDEA), textAlign = TextAlign.Center)
            BigButton("Open settings", { ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.packageName, null))) })
            QuietButton("Choose a photo", onGallery, color = Color.White)
        }
        RoundButton(Icons.Rounded.Close, "Close camera", onClose, Modifier.statusBarsPadding().padding(16.dp), container = Color(0x99101628), content = Color.White, sound = Sound.Back)
    }
}

@Composable
private fun Finder(onShot: (Uri) -> Unit, onGallery: () -> Unit) {
    val ctx = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val sfx = LocalSfx.current
    val toaster = LocalToaster.current
    val scope = rememberCoroutineScope()
    val flash = remember { Animatable(0f) }
    var torch by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val camera = remember {
        LifecycleCameraController(ctx).apply {
            setEnabledUseCases(CameraController.IMAGE_CAPTURE)
            imageCaptureMode = ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY
            bindToLifecycle(owner)
        }
    }
    androidx.compose.runtime.DisposableEffect(camera) { onDispose { camera.unbind() } }
    AndroidView({ PreviewView(it).apply { controller = camera; scaleType = PreviewView.ScaleType.FILL_CENTER } }, Modifier.fillMaxSize())
    // Corner marks that suggest a tall slip of paper
    Canvas(Modifier.fillMaxSize().padding(horizontal = 44.dp, vertical = 150.dp)) {
        val l = 34.dp.toPx(); val w = 5.dp.toPx(); val col = Color(0xFFFFF1E2)
        for ((x, sx) in listOf(0f to 1f, size.width to -1f)) for ((y, sy) in listOf(0f to 1f, size.height to -1f)) {
            drawLine(col, Offset(x, y), Offset(x + l * sx, y), w, StrokeCap.Round)
            drawLine(col, Offset(x, y), Offset(x, y + l * sy), w, StrokeCap.Round)
        }
    }
    Box(Modifier.fillMaxSize().graphicsLayer { alpha = flash.value }.background(Color.White))
    Box(Modifier.fillMaxSize()) {
        Row(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().navigationBarsPadding().padding(28.dp),
            Arrangement.SpaceBetween, Alignment.CenterVertically,
        ) {
            RoundButton(Icons.Rounded.Image, "Choose a photo instead", onGallery, size = 56.dp, container = Color(0x99101628), content = Color.White)
            Box(
                Modifier.size(84.dp).press(!busy, sound = null, buzz = null) {
                    busy = true
                    sfx.play(Sound.Shutter, Buzz.Thud)
                    scope.launch { flash.snapTo(0.85f); flash.animateTo(0f, tween(240)) }
                    val f = File(ctx.cacheDir, "shot.jpg")
                    camera.takePicture(
                        ImageCapture.OutputFileOptions.Builder(f).build(), ContextCompat.getMainExecutor(ctx),
                        object : ImageCapture.OnImageSavedCallback {
                            override fun onImageSaved(r: ImageCapture.OutputFileResults) = onShot(Uri.fromFile(f))
                            override fun onError(e: ImageCaptureException) { busy = false; toaster.fail("The camera missed that one. Try again.") }
                        },
                    )
                }.semantics { contentDescription = "Take photo" }.border(5.dp, Color.White, CircleShape).padding(10.dp).clip(CircleShape).background(Color(0xFFF0572F)),
            )
            RoundButton(if (torch) Icons.Rounded.FlashOn else Icons.Rounded.FlashOff, if (torch) "Turn light off" else "Turn light on", { torch = !torch; camera.enableTorch(torch) }, size = 56.dp, container = Color(0x99101628), content = Color.White)
        }
    }
}
