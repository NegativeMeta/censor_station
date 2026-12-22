// Translations and language selection. The controller imports `t` and the

// live `currentLanguage` binding; setLanguage updates storage and the binding.

const TRANSLATIONS = {
  es: {
    "tabs.censor": "CENSURA", "tabs.optimizer": "OPTIMIZAR",
    "optimizer.eyebrow": "OPTIMIZADOR", "optimizer.queueTitle": "Imágenes censuradas", "optimizer.previewEyebrow": "VISTA PREVIA", "optimizer.settingsTitle": "OPTIMIZACIÓN", "optimizer.previewEmpty": "Selecciona una imagen", "optimizer.previewHint": "Pulsa optimizar para ver el resultado", "optimizer.original": "ORIGINAL", "optimizer.optimized": "OPTIMIZADA", "optimizer.originalSize": "Original", "optimizer.optimizedSize": "Optimizada", "optimizer.reduction": "Reducción", "optimizer.dimensions": "Dimensiones", "optimizer.statusReady": "OPTIMIZER READY", "optimizer.empty": "Selecciona una carpeta para comenzar", "optimizer.inputEmpty": "Ninguna carpeta seleccionada", "optimizer.outputEmpty": "Se guardarán en la subcarpeta optimized si no eliges salida", "optimizer.chooseInput": "Abrir carpeta censurada", "optimizer.chooseOutput": "Carpeta optimizada", "optimizer.process": "Optimizar imágenes", "optimizer.saveAll": "Guardar optimizadas", "optimizer.format": "Formato de salida", "optimizer.formatOriginal": "Conservar formato", "optimizer.formatWebp": "WebP · recomendado", "optimizer.formatJpeg": "JPEG", "optimizer.formatPng": "PNG · sin pérdida", "optimizer.quality": "Calidad visual", "optimizer.lossless": "Modo sin pérdida", "optimizer.qualityHint": "PNG guarda la imagen tal cual. WebP y JPEG ocupan mucho menos y se ven casi igual.", "optimizer.localHint": "Todo el proceso ocurre localmente y los originales no se modifican.", "optimizer.pending": "Pendiente", "optimizer.ready": "Lista para guardar", "optimizer.processing": "Optimizando {current} de {total}…", "optimizer.completed": "Optimización terminada: {count} imágenes procesadas.", "optimizer.saveNoResults": "Optimiza al menos una imagen antes de guardar.", "optimizer.savedOne": "1 imagen optimizada guardada.", "optimizer.savedMany": "{count} imágenes optimizadas guardadas.", "optimizer.error": "No se pudo optimizar {name}: {message}",
    "brand.tag": "// LET'S CENSOR!", "topbar.tag": "MAGICAL FILTER // ONLINE", "language.label": "Idioma",
    "toolbar.chooseImage": "Abrir imagen", "toolbar.chooseInput": "Abrir carpeta", "toolbar.chooseOutput": "Carpeta de salida", "toolbar.outputUnsupported": "La carpeta de salida no está disponible en este navegador. Usa Chrome o Edge, o guarda las imágenes como ZIP.", "toolbar.noFolder": "Ninguna carpeta seleccionada", "toolbar.outputHint": "Se guardarán en la subcarpeta censored si no eliges salida", "toolbar.singleHint": "Se descargará al guardar esta imagen", "toolbar.outputName": "Salida: {name}", "toolbar.analyze": "Analizar imágenes (IA)", "toolbar.analyzeImage": "Analizar imagen (IA)", "toolbar.aiHelp": "Las funciones de IA cargan un modelo local y necesitan una GPU con suficiente VRAM para analizar con fluidez.", "toolbar.saveApproved": "Guardar aprobadas", "toolbar.saveImage": "Guardar imagen", "toolbar.saveGif": "Guardar GIF", "toolbar.unloadModel": "Liberar modelos",
    "status.ready": "ESTADO: LISTO", "status.review": "MODO: REVISIÓN",
    "queue.eyebrow": "COLA", "queue.title": "Imágenes", "queue.empty": "Abre un archivo o una carpeta para empezar.", "canvas.openFile": "Abrir archivo",
    "review.eyebrow": "REVISIÓN", "review.empty": "Selecciona una imagen", "review.previous": "Anterior", "review.next": "Siguiente",
    "canvas.noDetections": "Sin detecciones", "canvas.preview": "VISTA PREVIA EN VIVO // EDITOR DE MÁSCARAS", "canvas.auto": "Auto", "canvas.manual": "Manual",
    "layers.title": "AJUSTES", "layers.none": "Ninguna", "layers.stack": "CAPAS", "layers.empty": "Analiza una imagen para crear capas", "layers.noDetections": "No hay capas detectadas", "layers.layer": "Capa", "layers.add": "Añadir capa", "layers.delete": "Eliminar", "layers.manual": "Manual", "layers.auto": "Máscara automática", "layers.show": "Mostrar capa", "layers.hide": "Ocultar capa", "layers.selected": "{index} seleccionada",
    "censor.title": "CENSOR", "censor.type": "CENSOR TYPE", "censor.settings": "CENSURA", "censor.style": "Estilo de la selección", "censor.pixelate": "PÍXELES", "censor.blur": "DESENFOQUE", "censor.lines": "LÍNEAS", "censor.glowWhite": "BLANCO GLOW", "censor.pixelateOption": "Píxeles", "censor.blurOption": "Desenfoque", "censor.linesOption": "Múltiples líneas negras", "censor.glowWhiteOption": "Blanco resplandeciente",
    "controls.optionsTitle": "OPTIONS", "controls.padding": "Margen de seguridad", "controls.brushSize": "Tamaño del pincel", "controls.brushHelp": "Con el botón izquierdo pintas censura; si no hay capas, el primer clic crea una automáticamente. Con el derecho borras dentro de la zona seleccionada.", "controls.threshold": "Umbral automático", "controls.thresholdHelp": "¿Se le escapa alguna zona? Baja el umbral. ¿Marca de más? Súbelo.", "controls.scanLevel": "Intensidad del escaneo", "controls.scanLevelHelp": "Rápido mira la imagen una sola vez. Equilibrado también se acerca a las zonas dudosas. A fondo revisa cada rincón: tarda más y puede marcar cosas que estaban bien.", "scan.1": "Rápido", "scan.2": "Equilibrado", "scan.3": "A fondo", "controls.maskThreshold": "Precisión del contorno", "controls.maskThresholdHelp": "Ajusta el borde más al cuerpo. Después vuelve a analizar para verlo.", "controls.maskInset": "Ajuste interior", "controls.maskInsetHelp": "Recorta un poco el borde de la zona automática para no tapar de más.",
    "classes.title": "Partes a censurar", "classes.help": "Elige qué partes quieres que se detecten. Puedes cambiarlo cuando quieras.", "class.vagina": "Vagina", "class.penis": "Pene", "class.anus": "Ano",
    "actions.reject": "Rechazar y saltar", "actions.rejectShort": "Rechazar", "actions.approve": "APROBAR", "actions.approveAll": "APROBAR TODO", "actions.save": "GUARDAR", "layers.recheckHint": "Ctrl + clic para sumar a la re-revisión", "recheck.help": "Selecciona capas con Ctrl + clic y vuelve a detectarlas solo a ellas con el umbral actual (deslizador Umbral automático).", "recheck.run": "Re-revisar selección", "recheck.runOne": "Re-revisar 1 capa", "recheck.running": "Re-revisando {count} capas al {threshold}%…", "recheck.done": "{count} capas actualizadas.", "recheck.doneMissing": "{updated} actualizadas, {missing} sin coincidencia.", "save.saving": "Guardando…", "save.imagesSaved": "imágenes guardadas", "global.title": "Ajustes globales", "global.enable": "Aplicar a toda la cola", "global.help": "Actívalo y estos valores se aplican a todas las capas de todas las imágenes de la cola. Cambiar aquí reescribe cada capa; el pincel y las zonas dibujadas no se tocan.", "global.style": "Estilo para todas", "global.applied": "Ajustes globales aplicados a {count} capas.", "global.empty": "No hay capas en la cola. Analiza primero.", "global.previewing": "Vista previa en la imagen actual · {total} imágenes en cola.", "global.propagating": "Aplicando a la cola… {done}/{total} imágenes.",
        "notice.noImages": "No encontré imágenes compatibles en esa carpeta.", "notice.folderUnsupported": "Tu navegador no permite elegir carpetas. Usa Chrome o Edge recientes.", "notice.saveAtLeast": "Aprueba al menos una imagen antes de guardar aprobadas.", "notice.reviewComplete": "Ya no quedan imágenes por aprobar. ¿Quieres guardar ahora las imágenes aprobadas?", "notice.saveLater": "Las imágenes aprobadas quedaron listas. Puedes guardarlas con «Guardar aprobadas».", "notice.savedOne": "1 imagen guardada.", "notice.savedMany": "{count} imágenes guardadas.", "notice.analyzing": "Analizando carpeta localmente…", "notice.analyzingImage": "Analizando imagen localmente…", "notice.analysisDone": "Análisis terminado. Revisa cada imagen, ajusta las zonas y aprueba solo las correctas.", "notice.analysisImageDone": "Análisis terminado. Ajusta la zona y guarda la imagen cuando esté lista.", "notice.detectorUnavailable": "Detector automático no disponible: {message} Puedes seguir dibujando zonas manuales.", "notice.modelUnloaded": "Modelos liberados de la memoria. Se cargan de nuevo al analizar o seguir.", "notice.modelUnloadServerDown": "Sesión del navegador liberada. El servidor no respondió: arranca el backend para liberar su memoria también.", "notice.gifTooManyFrames": "«{name}» tiene {count} frames y el límite es {limit}. No se puede procesar ese GIF.", "dialog.gifLimitTitle": "GIF demasiado largo", "dialog.gifLimitBody": "«{name}» tiene {count} frames y el límite es {limit}. Reduce el GIF o divídelo en partes para censurarlo.", "dialog.dismiss": "Entendido", "gif.expanding": "Extrayendo frames del GIF…", "gif.framesLoaded": "frames cargados", "notice.gifReady": "GIF cargado: {count} frames en cola. Pulsa «Analizar» para detectar zonas.", "toolbar.analyzeGif": "Analizar frames",
    "status.approved": "Aprobada", "status.rejected": "Saltada", "status.pending": "Pendiente", "status.edited": "Editado", "status.noLayers": "Sin capas", "status.detectedOne": "1 capa detectada", "status.detectedMany": "{count} capas detectadas", "canvas.summaryOne": "1 capa · {status}", "canvas.summaryMany": "{count} capas · {status}", "canvas.manualHint": "Sin capas detectadas · haz clic para crear una capa", "progress.none": "Sin carpeta", "progress.one": "1 aprobada", "progress.many": "{count} aprobadas", "progress.detail": "{count} de {total} aprobadas", "progress.analyzing": "Analizando {current} de {total}", "footer.local": "Censor Station 0.1 · procesamiento local", "footer.motto": "Let's censor until the world is free and this tool becomes useless!", "footer.instructions": "Izquierdo pinta · derecho borra"
  },
  en: {
    "tabs.censor": "CENSOR", "tabs.optimizer": "OPTIMIZE",
    "optimizer.eyebrow": "OPTIMIZER", "optimizer.queueTitle": "Censored images", "optimizer.previewEyebrow": "PREVIEW", "optimizer.settingsTitle": "OPTIMIZATION", "optimizer.previewEmpty": "Select an image", "optimizer.previewHint": "Press optimize to see the result", "optimizer.original": "ORIGINAL", "optimizer.optimized": "OPTIMIZED", "optimizer.originalSize": "Original", "optimizer.optimizedSize": "Optimized", "optimizer.reduction": "Reduction", "optimizer.dimensions": "Dimensions", "optimizer.statusReady": "OPTIMIZER READY", "optimizer.empty": "Choose a folder to begin", "optimizer.inputEmpty": "No folder selected", "optimizer.outputEmpty": "Saved in the optimized subfolder if no output folder is chosen", "optimizer.chooseInput": "Choose censored folder", "optimizer.chooseOutput": "Optimized folder", "optimizer.process": "Optimize images", "optimizer.saveAll": "Save optimized", "optimizer.format": "Output format", "optimizer.formatOriginal": "Keep original format", "optimizer.formatWebp": "WebP · recommended", "optimizer.formatJpeg": "JPEG", "optimizer.formatPng": "PNG · lossless", "optimizer.quality": "Visual quality", "optimizer.lossless": "Lossless mode", "optimizer.qualityHint": "PNG keeps the image exactly as it is. WebP and JPEG take much less space and look almost the same.", "optimizer.localHint": "Everything runs locally and originals are never modified.", "optimizer.pending": "Pending", "optimizer.ready": "Ready to save", "optimizer.processing": "Optimizing {current} of {total}…", "optimizer.completed": "Optimization complete: {count} images processed.", "optimizer.saveNoResults": "Optimize at least one image before saving.", "optimizer.savedOne": "1 optimized image saved.", "optimizer.savedMany": "{count} optimized images saved.", "optimizer.error": "Could not optimize {name}: {message}",
    "brand.tag": "// LET'S CENSOR!", "topbar.tag": "MAGICAL FILTER // ONLINE", "language.label": "Language",
    "toolbar.chooseImage": "Open image", "toolbar.chooseInput": "Open folder", "toolbar.chooseOutput": "Output folder", "toolbar.outputUnsupported": "The output folder is not available in this browser. Use Chrome or Edge, or save the images as a ZIP.", "toolbar.noFolder": "No folder selected", "toolbar.outputHint": "Files are saved in a censored subfolder if no output is chosen", "toolbar.singleHint": "The image will download when saved", "toolbar.outputName": "Output: {name}", "toolbar.analyze": "Analyze images (AI)", "toolbar.analyzeImage": "Analyze image (AI)", "toolbar.aiHelp": "AI features load a local model and need a GPU with enough VRAM to analyze smoothly.", "toolbar.saveApproved": "Save approved", "toolbar.saveImage": "Save image", "toolbar.saveGif": "Save GIF", "toolbar.unloadModel": "Unload models",
    "status.ready": "STATUS: READY", "status.review": "MODE: REVIEW",
    "queue.eyebrow": "QUEUE", "queue.title": "Images", "queue.empty": "Open a file or folder to begin.", "canvas.openFile": "Open file",
    "review.eyebrow": "REVIEW", "review.empty": "Select an image", "review.previous": "Previous", "review.next": "Next",
    "canvas.noDetections": "No detections", "canvas.preview": "LIVE PREVIEW // MASK EDITOR", "canvas.auto": "Auto", "canvas.manual": "Manual",
    "layers.title": "SETTINGS", "layers.none": "None", "layers.stack": "LAYER STACK", "layers.empty": "Analyze an image to create layers", "layers.noDetections": "No layers detected", "layers.layer": "Layer", "layers.add": "Add layer", "layers.delete": "Delete", "layers.manual": "Manual", "layers.auto": "Automatic mask", "layers.show": "Show layer", "layers.hide": "Hide layer", "layers.selected": "{index} selected",
    "censor.title": "CENSOR", "censor.type": "CENSOR TYPE", "censor.settings": "CENSOR SETTINGS", "censor.style": "Selection style", "censor.pixelate": "PIXELATE", "censor.blur": "BLUR", "censor.lines": "LINES", "censor.glowWhite": "WHITE GLOW", "censor.pixelateOption": "Pixels", "censor.blurOption": "Blur", "censor.linesOption": "Multiple black lines", "censor.glowWhiteOption": "Glowing white",
    "controls.optionsTitle": "OPTIONS", "controls.padding": "Safety margin", "controls.brushSize": "Brush size", "controls.brushHelp": "Left click paints censorship; if there are no layers, the first click creates one automatically. Right click erases inside the selected area.", "controls.threshold": "Automatic threshold", "controls.thresholdHelp": "Missing a spot? Lower it. Marking too much? Raise it.", "controls.scanLevel": "Scan intensity", "controls.scanLevelHelp": "Fast looks at the image once. Balanced also moves closer to doubtful spots. Thorough checks every corner: slower, and it may mark things that were fine.", "scan.1": "Fast", "scan.2": "Balanced", "scan.3": "Thorough", "controls.maskThreshold": "Contour precision", "controls.maskThresholdHelp": "Makes the outline fit the body more closely. Analyze again to see it.", "controls.maskInset": "Inner adjustment", "controls.maskInsetHelp": "Trims the edge of the automatic area a little so it covers less.",
    "classes.title": "Parts to censor", "classes.help": "Choose which parts should be detected. You can change it whenever you like.", "class.vagina": "Vagina", "class.penis": "Penis", "class.anus": "Anus",
    "actions.reject": "Reject and skip", "actions.rejectShort": "Reject", "actions.approve": "APPROVE", "actions.approveAll": "APPROVE ALL", "actions.save": "SAVE", "layers.recheckHint": "Ctrl + click to add to re-check", "recheck.help": "Select layers with Ctrl + click and re-detect only them with the current threshold (Automatic threshold slider).", "recheck.run": "Re-check selection", "recheck.runOne": "Re-check 1 layer", "recheck.running": "Re-checking {count} layers at {threshold}%…", "recheck.done": "{count} layers updated.", "recheck.doneMissing": "{updated} updated, {missing} with no match.", "save.saving": "Saving…", "save.imagesSaved": "images saved", "global.title": "Global settings", "global.enable": "Apply to whole queue", "global.help": "Enable it and these values apply to every layer of every queued image. Changing here rewrites each layer; brush strokes and drawn areas stay untouched.", "global.style": "Style for all", "global.applied": "Global settings applied to {count} layers.", "global.empty": "No layers in the queue. Analyze first.", "global.previewing": "Previewing on the current image · {total} images queued.", "global.propagating": "Applying to the queue… {done}/{total} images.",
    "notice.noImages": "No compatible images were found in that folder.", "notice.folderUnsupported": "Your browser cannot choose folders. Use a recent version of Chrome or Edge.", "notice.saveAtLeast": "Approve at least one image before saving approved files.", "notice.reviewComplete": "There are no more images to approve. Do you want to save the approved images now?", "notice.saveLater": "The approved images are ready. You can save them with “Save approved”.", "notice.savedOne": "1 image saved.", "notice.savedMany": "{count} images saved.", "notice.analyzing": "Analyzing folder locally…", "notice.analyzingImage": "Analyzing image locally…", "notice.analysisDone": "Analysis complete. Review each image, adjust the areas and approve only the correct ones.", "notice.analysisImageDone": "Analysis complete. Adjust the area and save the image when ready.", "notice.detectorUnavailable": "Automatic detector unavailable: {message} You can continue drawing manual areas.", "notice.modelUnloaded": "Models unloaded from memory. They load again when you analyze or track.",     "notice.modelUnloadServerDown": "Browser session released. The server did not respond: start the backend to free its memory too.", "notice.gifTooManyFrames": "“{name}” has {count} frames and the limit is {limit}. That GIF cannot be processed.", "dialog.gifLimitTitle": "GIF too long", "dialog.gifLimitBody": "“{name}” has {count} frames and the limit is {limit}. Trim the GIF or split it into parts to censor it.", "dialog.dismiss": "Got it", "gif.expanding": "Extracting GIF frames…", "gif.framesLoaded": "frames loaded", "notice.gifReady": "GIF loaded: {count} frames queued. Press “Analyze” to detect areas.", "toolbar.analyzeGif": "Analyze frames",
    "status.approved": "Approved", "status.rejected": "Skipped", "status.pending": "Pending", "status.edited": "Edited", "status.noLayers": "No layers", "status.detectedOne": "1 layer detected", "status.detectedMany": "{count} layers detected", "canvas.summaryOne": "1 layer · {status}", "canvas.summaryMany": "{count} layers · {status}", "canvas.manualHint": "No layers detected · click to create a layer", "progress.none": "No folder", "progress.one": "1 approved", "progress.many": "{count} approved", "progress.detail": "{count} of {total} approved", "progress.analyzing": "Analyzing {current} of {total}", "footer.local": "Censor Station 0.1 · local processing", "footer.motto": "Let's censor until the world is free and this tool becomes useless!", "footer.instructions": "Left click paints · right click erases"
  },
  ja: {
    "tabs.censor": "検閲", "tabs.optimizer": "最適化",
    "optimizer.eyebrow": "オプティマイザー", "optimizer.queueTitle": "検閲済み画像", "optimizer.previewEyebrow": "プレビュー", "optimizer.settingsTitle": "最適化", "optimizer.previewEmpty": "画像を選択", "optimizer.previewHint": "最適化を押すと結果を表示", "optimizer.original": "元画像", "optimizer.optimized": "最適化後", "optimizer.originalSize": "元サイズ", "optimizer.optimizedSize": "最適化後", "optimizer.reduction": "削減率", "optimizer.dimensions": "サイズ", "optimizer.statusReady": "最適化の準備完了", "optimizer.empty": "開始するフォルダーを選択", "optimizer.inputEmpty": "フォルダー未選択", "optimizer.outputEmpty": "出力先を選ばない場合、optimized サブフォルダーに保存します", "optimizer.chooseInput": "検閲済みフォルダー", "optimizer.chooseOutput": "最適化フォルダー", "optimizer.process": "画像を最適化", "optimizer.saveAll": "最適化画像を保存", "optimizer.format": "出力形式", "optimizer.formatOriginal": "元の形式を維持", "optimizer.formatWebp": "WebP · 推奨", "optimizer.formatJpeg": "JPEG", "optimizer.formatPng": "PNG · 可逆", "optimizer.quality": "画質", "optimizer.lossless": "可逆モード", "optimizer.qualityHint": "PNGは画像をそのまま保存します。WebPとJPEGは容量を大きく減らしても見た目はほぼ同じです。", "optimizer.localHint": "すべてローカルで処理し、元画像は変更しません。", "optimizer.pending": "保留", "optimizer.ready": "保存準備完了", "optimizer.processing": "{current} / {total} 件を最適化中…", "optimizer.completed": "最適化完了: {count}枚を処理しました。", "optimizer.saveNoResults": "保存する前に画像を最適化してください。", "optimizer.savedOne": "最適化画像を1枚保存しました。", "optimizer.savedMany": "最適化画像を{count}枚保存しました。", "optimizer.error": "{name}を最適化できませんでした: {message}",
    "brand.tag": "// 検閲しよう!", "topbar.tag": "魔法フィルター // ONLINE", "language.label": "言語",
    "toolbar.chooseImage": "画像を開く", "toolbar.chooseInput": "フォルダーを選択", "toolbar.chooseOutput": "出力フォルダー", "toolbar.outputUnsupported": "このブラウザでは出力フォルダーを利用できません。Chrome または Edge を使用するか、ZIP で保存してください。", "toolbar.noFolder": "フォルダー未選択", "toolbar.outputHint": "出力先を選ばない場合、censored サブフォルダーに保存します", "toolbar.singleHint": "保存すると画像をダウンロードします", "toolbar.outputName": "出力: {name}", "toolbar.analyze": "画像をすべて解析（AI）", "toolbar.analyzeImage": "この画像を解析（AI）", "toolbar.aiHelp": "AI機能はローカルモデルを読み込むため、快適に解析するには十分なVRAMを備えたGPUが必要です。", "toolbar.saveApproved": "承認済みを保存", "toolbar.saveImage": "画像を保存", "toolbar.saveGif": "GIFを保存", "toolbar.unloadModel": "全モデルを解放",
    "status.ready": "状態: 準備完了", "status.review": "モード: レビュー",
    "queue.eyebrow": "キュー", "queue.title": "画像", "queue.empty": "ファイルまたはフォルダーを開いて開始", "canvas.openFile": "ファイルを開く",
    "review.eyebrow": "レビュー", "review.empty": "画像を選択", "review.previous": "前へ", "review.next": "次へ",
    "canvas.noDetections": "検出なし", "canvas.preview": "ライブプレビュー // マスクエディター", "canvas.auto": "自動", "canvas.manual": "手動",
    "layers.title": "設定", "layers.none": "なし", "layers.stack": "レイヤー", "layers.empty": "画像を解析してレイヤーを作成", "layers.noDetections": "レイヤー未検出", "layers.layer": "レイヤー", "layers.add": "レイヤー追加", "layers.delete": "削除", "layers.manual": "手動", "layers.auto": "自動マスク", "layers.show": "レイヤーを表示", "layers.hide": "レイヤーを隠す", "layers.selected": "{index} 件を選択",
    "censor.title": "検閲", "censor.type": "検閲タイプ", "censor.settings": "検閲設定", "censor.style": "選択範囲のスタイル", "censor.pixelate": "PIXELATE", "censor.blur": "BLUR", "censor.lines": "ライン", "censor.glowWhite": "白い光", "censor.pixelateOption": "ピクセル", "censor.blurOption": "ぼかし", "censor.linesOption": "複数の黒い線", "censor.glowWhiteOption": "光る白",
    "controls.optionsTitle": "オプション", "controls.padding": "安全マージン", "controls.brushSize": "ブラシサイズ", "controls.brushHelp": "左クリックで検閲を追加します。レイヤーがない場合、最初のクリックで自動作成します。右クリックで選択範囲から削除します。", "controls.threshold": "自動しきい値", "controls.thresholdHelp": "見つからない部分がある？下げてみて。検出しすぎ？上げてみて。", "controls.scanLevel": "スキャン強度", "controls.scanLevelHelp": "高速は画像を一度だけ見ます。バランスは怪しい場所を拡大して確認します。徹底は隅々まで見るので時間がかかり、問題ない部分まで検出することがあります。", "scan.1": "高速", "scan.2": "バランス", "scan.3": "徹底", "controls.maskThreshold": "輪郭の精度", "controls.maskThresholdHelp": "輪郭を体に合わせて調整します。再解析すると反映されます。", "controls.maskInset": "内側調整", "controls.maskInsetHelp": "自動で検出した範囲の端を少し内側にして、覆いすぎないようにします。",
    "classes.title": "検閲する部位", "classes.help": "検出したい部位を選べます。いつでも変更できます。", "class.vagina": "膣", "class.penis": "陰茎", "class.anus": "肛門",
    "actions.reject": "拒否してスキップ", "actions.rejectShort": "拒否", "actions.approve": "承認", "actions.approveAll": "すべて承認", "actions.save": "保存", "layers.recheckHint": "Ctrl + クリックで再チェックに追加", "recheck.help": "Ctrl + クリックでレイヤーを選択し、現在のしきい値（自動しきい値スライダー）でそれだけを再検出します。", "recheck.run": "選択を再チェック", "recheck.runOne": "1レイヤーを再チェック", "recheck.running": "{count}レイヤーを{threshold}%で再チェック中…", "recheck.done": "{count}レイヤーを更新しました。", "recheck.doneMissing": "{updated}件更新、{missing}件は一致なし。", "save.saving": "保存中…", "save.imagesSaved": "枚保存済み", "global.title": "全体設定", "global.enable": "キュー全体に適用", "global.help": "有効にすると、ここでの値がキューの全画像・全レイヤーに適用されます。ブラシや描画範囲は変更されません。", "global.style": "全体のスタイル", "global.applied": "{count}レイヤーに全体設定を適用しました。", "global.empty": "キューにレイヤーがありません。先に解析してください。", "global.previewing": "現在の画像でプレビュー中 · キューに{total}枚。", "global.propagating": "キューに適用中… {done}/{total}枚。",
    "notice.noImages": "対応する画像が見つかりません。", "notice.folderUnsupported": "このブラウザーではフォルダーを選択できません。新しい Chrome または Edge を使用してください。", "notice.saveAtLeast": "保存する前に画像を1枚以上承認してください。", "notice.reviewComplete": "承認する画像はもうありません。承認済みの画像を保存しますか？", "notice.saveLater": "承認済みの画像を保存できます。「承認済みを保存」を押してください。", "notice.savedOne": "1枚を保存しました。", "notice.savedMany": "{count}枚を保存しました。", "notice.analyzing": "フォルダーをローカル解析中…", "notice.analyzingImage": "画像をローカル解析中…", "notice.analysisDone": "解析完了。各画像を確認し、必要なら調整して承認してください。", "notice.analysisImageDone": "解析完了。範囲を調整して、準備ができたら画像を保存してください。", "notice.detectorUnavailable": "自動検出が利用できません: {message} 手動で範囲を描けます。", "notice.modelUnloaded": "モデルをメモリから解放しました。解析時に自動で再読み込みします。",     "notice.modelUnloadServerDown": "ブラウザーのセッションを解放しました。サーバーが応答しません: バックエンドを起動してください。", "notice.gifTooManyFrames": "「{name}」は{count}フレームあり、上限は{limit}です。このGIFは処理できません。", "dialog.gifLimitTitle": "GIFが長すぎます", "dialog.gifLimitBody": "「{name}」は{count}フレームあり、上限は{limit}です。短くするか分割して検閲してください。", "dialog.dismiss": "了解", "gif.expanding": "GIFのフレームを展開中…", "gif.framesLoaded": "フレーム展開済み", "notice.gifReady": "GIFを読み込みました:{count}フレームをキューに追加しました。「解析」を押して検出してください。", "toolbar.analyzeGif": "フレームを解析",
    "status.approved": "承認済み", "status.rejected": "スキップ", "status.pending": "保留", "status.edited": "編集済み", "status.noLayers": "レイヤーなし", "status.detectedOne": "1レイヤーを検出", "status.detectedMany": "{count}レイヤーを検出", "canvas.summaryOne": "1レイヤー · {status}", "canvas.summaryMany": "{count}レイヤー · {status}", "canvas.manualHint": "レイヤー未検出 · クリックでレイヤーを作成", "progress.none": "フォルダーなし", "progress.one": "1件承認", "progress.many": "{count}件承認", "progress.detail": "{count} / {total} 件承認", "progress.analyzing": "{current} / {total} 件を解析中", "footer.local": "Censor Station 0.1 · ローカル処理", "footer.motto": "Let's censor until the world is free and this tool becomes useless!", "footer.instructions": "左クリックで追加 · 右クリックで削除"
  },
  zh: {
    "tabs.censor": "遮挡", "tabs.optimizer": "优化",
    "optimizer.eyebrow": "优化器", "optimizer.queueTitle": "已遮挡图片", "optimizer.previewEyebrow": "预览", "optimizer.settingsTitle": "图片优化", "optimizer.previewEmpty": "选择一张图片", "optimizer.previewHint": "点击优化查看结果", "optimizer.original": "原图", "optimizer.optimized": "优化后", "optimizer.originalSize": "原始大小", "optimizer.optimizedSize": "优化后", "optimizer.reduction": "减少比例", "optimizer.dimensions": "尺寸", "optimizer.statusReady": "优化器就绪", "optimizer.empty": "选择文件夹开始", "optimizer.inputEmpty": "未选择文件夹", "optimizer.outputEmpty": "未选择输出文件夹时会保存到 optimized 子文件夹", "optimizer.chooseInput": "选择已遮挡文件夹", "optimizer.chooseOutput": "优化输出文件夹", "optimizer.process": "优化图片", "optimizer.saveAll": "保存优化图片", "optimizer.format": "输出格式", "optimizer.formatOriginal": "保留原格式", "optimizer.formatWebp": "WebP · 推荐", "optimizer.formatJpeg": "JPEG", "optimizer.formatPng": "PNG · 无损", "optimizer.quality": "视觉质量", "optimizer.lossless": "无损模式", "optimizer.qualityHint": "PNG 原样保存图像。WebP 和 JPEG 体积小很多，看起来几乎一样。", "optimizer.localHint": "所有处理都在本地完成，原图不会被修改。", "optimizer.pending": "待处理", "optimizer.ready": "可以保存", "optimizer.processing": "正在优化 {current} / {total}…", "optimizer.completed": "优化完成：已处理 {count} 张图片。", "optimizer.saveNoResults": "请先优化至少一张图片再保存。", "optimizer.savedOne": "已保存 1 张优化图片。", "optimizer.savedMany": "已保存 {count} 张优化图片。", "optimizer.error": "无法优化 {name}：{message}",
    "brand.tag": "// 开始遮挡!", "topbar.tag": "魔法过滤器 // ONLINE", "language.label": "语言",
    "toolbar.chooseImage": "打开图片", "toolbar.chooseInput": "选择文件夹", "toolbar.chooseOutput": "输出文件夹", "toolbar.outputUnsupported": "此浏览器不支持输出文件夹。请使用 Chrome 或 Edge，或保存为 ZIP。", "toolbar.noFolder": "未选择文件夹", "toolbar.outputHint": "未选择输出文件夹时，会保存到 censored 子文件夹", "toolbar.singleHint": "保存时将下载这张图片", "toolbar.outputName": "输出：{name}", "toolbar.analyze": "分析全部图片（AI）", "toolbar.analyzeImage": "分析当前图片（AI）", "toolbar.aiHelp": "AI 功能需要加载本地模型，建议使用显存充足的 GPU 以获得流畅体验。", "toolbar.saveApproved": "保存已批准", "toolbar.saveImage": "保存图片", "toolbar.saveGif": "保存 GIF", "toolbar.unloadModel": "释放所有模型",
    "status.ready": "状态：就绪", "status.review": "模式：审核",
    "queue.eyebrow": "队列", "queue.title": "图片", "queue.empty": "打开文件或文件夹开始", "canvas.openFile": "打开文件",
    "review.eyebrow": "审核", "review.empty": "选择一张图片", "review.previous": "上一张", "review.next": "下一张",
    "canvas.noDetections": "没有检测结果", "canvas.preview": "实时预览 // 遮挡编辑器", "canvas.auto": "自动", "canvas.manual": "手动",
    "layers.title": "设置", "layers.none": "无", "layers.stack": "图层堆栈", "layers.empty": "分析图片以创建图层", "layers.noDetections": "未检测到图层", "layers.layer": "图层", "layers.add": "添加图层", "layers.delete": "删除", "layers.manual": "手动", "layers.auto": "自动蒙版", "layers.show": "显示图层", "layers.hide": "隐藏图层", "layers.selected": "已选择第 {index} 个",
    "censor.title": "审查", "censor.type": "遮挡类型", "censor.settings": "遮挡设置", "censor.style": "选区样式", "censor.pixelate": "PIXELATE", "censor.blur": "BLUR", "censor.lines": "黑线", "censor.glowWhite": "白色光晕", "censor.pixelateOption": "像素化", "censor.blurOption": "模糊", "censor.linesOption": "多条黑线", "censor.glowWhiteOption": "发光白色",
    "controls.optionsTitle": "选项", "controls.padding": "安全边距", "controls.brushSize": "画笔大小", "controls.brushHelp": "左键绘制遮挡；如果没有图层，第一次点击会自动创建。右键在选区内擦除。", "controls.threshold": "自动阈值", "controls.thresholdHelp": "有漏掉的区域？调低。误报太多？调高。", "controls.scanLevel": "扫描强度", "controls.scanLevelHelp": "快速只看一遍图像。均衡还会放大可疑区域仔细看。彻底会检查每个角落，更慢，也可能标出本来没问题的部分。", "scan.1": "快速", "scan.2": "均衡", "scan.3": "彻底", "controls.maskThreshold": "轮廓精度", "controls.maskThresholdHelp": "让轮廓更贴合身体。重新分析后即可看到。", "controls.maskInset": "内部调整", "controls.maskInsetHelp": "把自动检测区域的边缘稍微收进去，避免遮挡过多。",
    "classes.title": "要遮挡的部位", "classes.help": "选择要检测的部位，随时可以更改。", "class.vagina": "阴道", "class.penis": "阴茎", "class.anus": "肛门",
    "actions.reject": "拒绝并跳过", "actions.rejectShort": "拒绝", "actions.approve": "批准", "actions.approveAll": "全部批准", "actions.save": "保存", "layers.recheckHint": "按住 Ctrl 并点击加入重新检查", "recheck.help": "按住 Ctrl 并点击选择图层，仅用当前阈值（自动阈值滑块）重新检测它们。", "recheck.run": "重新检查所选", "recheck.runOne": "重新检查 1 个图层", "recheck.running": "正在以 {threshold}% 重新检查 {count} 个图层…", "recheck.done": "已更新 {count} 个图层。", "recheck.doneMissing": "已更新 {updated} 个，{missing} 个无匹配。", "save.saving": "正在保存…", "save.imagesSaved": "张图片已保存", "global.title": "全局设置", "global.enable": "应用于整个队列", "global.help": "启用后，这些值将应用于队列中所有图片的所有图层。画笔和已绘制区域不受影响。", "global.style": "全部样式", "global.applied": "全局设置已应用于 {count} 个图层。", "global.empty": "队列中没有图层。请先分析。", "global.previewing": "正在当前图片上预览 · 队列共 {total} 张。", "global.propagating": "正在应用于队列… {done}/{total} 张。",
    "notice.noImages": "文件夹中没有兼容的图片。", "notice.folderUnsupported": "你的浏览器不支持选择文件夹。请使用新版 Chrome 或 Edge。", "notice.saveAtLeast": "请先批准至少一张图片再保存。", "notice.reviewComplete": "已经没有需要批准的图片了。现在要保存已批准的图片吗？", "notice.saveLater": "已批准的图片已经准备好。你可以点击“保存已批准”进行保存。", "notice.savedOne": "已保存 1 张图片。", "notice.savedMany": "已保存 {count} 张图片。", "notice.analyzing": "正在本地分析文件夹…", "notice.analyzingImage": "正在本地分析图片…", "notice.analysisDone": "分析完成。请检查每张图片，调整区域后再批准。", "notice.analysisImageDone": "分析完成。请调整区域，准备好后保存图片。", "notice.detectorUnavailable": "自动检测不可用：{message} 你仍可手动绘制区域。", "notice.modelUnloaded": "模型已从内存释放。分析时会自动重新加载。",     "notice.modelUnloadServerDown": "已释放浏览器会话。服务器无响应：请启动后端以释放其内存。", "notice.gifTooManyFrames": "“{name}”有 {count} 帧，上限为 {limit}。无法处理该 GIF。", "dialog.gifLimitTitle": "GIF 过长", "dialog.gifLimitBody": "“{name}”有 {count} 帧，上限为 {limit}。请裁剪或拆分后再进行遮挡。", "dialog.dismiss": "知道了", "gif.expanding": "正在提取 GIF 帧…", "gif.framesLoaded": "帧已加载", "notice.gifReady": "GIF 已加载：队列中有 {count} 帧。点击“分析”检测区域。", "toolbar.analyzeGif": "分析帧",
    "status.approved": "已批准", "status.rejected": "已跳过", "status.pending": "待处理", "status.edited": "已编辑", "status.noLayers": "无图层", "status.detectedOne": "检测到 1 个图层", "status.detectedMany": "检测到 {count} 个图层", "canvas.summaryOne": "1 个图层 · {status}", "canvas.summaryMany": "{count} 个图层 · {status}", "canvas.manualHint": "未检测到图层 · 点击创建图层", "progress.none": "未选择文件夹", "progress.one": "已批准 1 张", "progress.many": "已批准 {count} 张", "progress.detail": "已批准 {count} / {total} 张", "progress.analyzing": "正在分析 {current} / {total}", "footer.local": "Censor Station 0.1 · 本地处理", "footer.motto": "Let's censor until the world is free and this tool becomes useless!", "footer.instructions": "左键绘制 · 右键擦除"
  }
};

const ADDITIONAL_TRANSLATIONS = {
  es: {
    "toolbar.chooseMedia": "Abrir imagen o MP4",
    "queue.analyzingSelection": "Analizando {count} imágenes seleccionadas…",
    "queue.selectionAnalysisDone": "Análisis terminado: {count} imágenes seleccionadas.",
    "queue.analysisPartial": "{updated} imágenes analizadas; {failed} fallaron.",
    "video.expanding": "Extrayendo frames del MP4…",
    "video.ready": "MP4 cargado: {count} frames en cola. El audio no se incluirá en el GIF. Pulsa «Analizar imágenes» para detectar zonas.",
    "video.frameLimit": "El MP4 requiere {count} frames a 24 fps y supera el límite de {limit}.",
    "analysis.cancel": "Cancelar",
    "analysis.cancelling": "Deteniendo…",
    "analysis.cancelTitle": "Se detendrá al terminar la imagen en curso.",
    "analysis.cancelPending": "Se detendrá al terminar la imagen en curso.",
    "analysis.cancelled": "Análisis cancelado tras {completed} imágenes. Se conservaron los resultados ya completados.",
    "analysis.cancelledCurrent": "Terminó la imagen en curso; no se analizarán más imágenes.",
  },
  en: {
    "toolbar.chooseMedia": "Open image or MP4",
    "queue.analyzingSelection": "Analyzing {count} selected images…",
    "queue.selectionAnalysisDone": "Analysis complete: {count} selected images.",
    "queue.analysisPartial": "{updated} images analyzed; {failed} failed.",
    "video.expanding": "Extracting MP4 frames…",
    "video.ready": "MP4 loaded: {count} frames queued. MP4 audio is not included in the GIF. Press “Analyze images” to detect areas.",
    "video.frameLimit": "The MP4 needs {count} frames at 24 FPS, exceeding the {limit}-frame limit.",
    "analysis.cancel": "Cancel",
    "analysis.cancelling": "Stopping…",
    "analysis.cancelTitle": "Stops after the image currently being analyzed.",
    "analysis.cancelPending": "Analysis will stop after the current image finishes.",
    "analysis.cancelled": "Analysis stopped after {completed} images. Completed results were kept.",
    "analysis.cancelledCurrent": "The current image finished; no more images were analyzed.",
  },
  ja: {
    "toolbar.chooseMedia": "画像またはMP4を開く",
    "queue.analyzingSelection": "選択した {count} 枚の画像を解析中…",
    "queue.selectionAnalysisDone": "解析完了: 選択した {count} 枚。",
    "queue.analysisPartial": "{updated} 枚を解析、{failed} 枚失敗。",
    "video.expanding": "MP4のフレームを抽出中…",
    "video.ready": "MP4を読み込みました: {count} フレームをキューに追加しました。MP4の音声はGIFに含まれません。「画像を解析」を押してください。",
    "video.frameLimit": "MP4は24 FPSで{count}フレーム必要で、上限{limit}を超えています。",
    "analysis.cancel": "キャンセル",
    "analysis.cancelling": "停止中…",
    "analysis.cancelTitle": "現在の画像の解析後に停止します。",
    "analysis.cancelPending": "現在の画像の解析後に停止します。",
    "analysis.cancelled": "{completed} 枚の解析後に停止しました。完了済みの結果は保持されています。",
    "analysis.cancelledCurrent": "現在の画像が完了しました。以降の画像は解析しません。",
  },
  zh: {
    "toolbar.chooseMedia": "打开图像或 MP4",
    "queue.analyzingSelection": "正在分析所选的 {count} 张图片…",
    "queue.selectionAnalysisDone": "分析完成：所选的 {count} 张图片。",
    "queue.analysisPartial": "已分析 {updated} 张图片；{failed} 张失败。",
    "video.expanding": "正在提取 MP4 帧…",
    "video.ready": "MP4 已加载：{count} 帧已加入队列。GIF 不会包含 MP4 音频。点击“分析图片”检测区域。",
    "video.frameLimit": "MP4 以 24 FPS 需要 {count} 帧，超过 {limit} 帧上限。",
    "analysis.cancel": "取消",
    "analysis.cancelling": "正在停止…",
    "analysis.cancelTitle": "当前图片分析完成后停止。",
    "analysis.cancelPending": "当前图片分析完成后将停止。",
    "analysis.cancelled": "已在分析 {completed} 张图片后停止。已完成的结果已保留。",
    "analysis.cancelledCurrent": "当前图片已完成；后续图片未分析。",
  },
};

const GIF_EXPORT_COPY = {
  es: { "gif.export": "EXPORTAR GIF", "gif.target": "Peso máximo", "gif.unlimited": "Sin límite", "gif.targetHelp": "0 mantiene el tamaño original. Si pones un límite, se prueban tamaños más pequeños sin quitar fotogramas.", "gif.tooLarge": "No se pudo alcanzar el peso objetivo. Aumenta el límite." },
  en: { "gif.export": "GIF EXPORT", "gif.target": "Maximum file size", "gif.unlimited": "Unlimited", "gif.targetHelp": "0 keeps the original size. If you set a limit, smaller sizes are tried without dropping frames.", "gif.tooLarge": "Unable to meet the target file size. Increase the limit." },
  ja: { "gif.export": "GIF書き出し", "gif.target": "最大ファイルサイズ", "gif.unlimited": "制限なし", "gif.targetHelp": "0は元のサイズを維持します。上限を設定すると、フレームを削除せず小さいサイズを試します。", "gif.tooLarge": "目標サイズに収まりません。上限を増やしてください。" },
  zh: { "gif.export": "导出GIF", "gif.target": "最大文件大小", "gif.unlimited": "无限制", "gif.targetHelp": "0 保持原始大小。设置上限后会尝试更小的尺寸，不删除帧。", "gif.tooLarge": "无法满足目标大小，请提高上限。" },
};
for (const language of Object.keys(GIF_EXPORT_COPY)) Object.assign(ADDITIONAL_TRANSLATIONS[language], GIF_EXPORT_COPY[language]);

const PLAY_COPY = {
  es: {
    "play.play": "Reproducir",
    "play.stop": "Detener",
    "play.title": "Reproducir la animación con las censuras aplicadas",
    "play.loadError": "No se pudo preparar la reproducción: {message}",
  },
  en: {
    "play.play": "Play",
    "play.stop": "Stop",
    "play.title": "Play the animation with censorship applied",
    "play.loadError": "Could not prepare playback: {message}",
  },
  ja: {
    "play.play": "再生",
    "play.stop": "停止",
    "play.title": "検閲を適用したアニメーションを再生",
    "play.loadError": "再生を準備できませんでした: {message}",
  },
  zh: {
    "play.play": "播放",
    "play.stop": "停止",
    "play.title": "播放已应用遮挡的动画",
    "play.loadError": "无法准备播放：{message}",
  },
};
for (const language of Object.keys(PLAY_COPY)) Object.assign(ADDITIONAL_TRANSLATIONS[language], PLAY_COPY[language]);

const GLOBAL_UI_COPY = {
  es: {
    "global.title": "GLOBAL",
    "global.scope": "{layers} capas · {images} imágenes",
    "global.scopeEmpty": "Sin capas todavía",
    "global.chip": "GLOBAL · {layers}",
    "global.help": "Actívalo para aplicar el estilo de la capa actual a toda la cola y a las capas nuevas. El pincel y las zonas dibujadas no se tocan.",
  },
  en: {
    "global.title": "GLOBAL",
    "global.scope": "{layers} layers · {images} images",
    "global.scopeEmpty": "No layers yet",
    "global.chip": "GLOBAL · {layers}",
    "global.help": "Enable it to apply the current layer style to the whole queue and to new layers. Brush strokes and drawn areas stay untouched.",
  },
  ja: {
    "global.title": "グローバル",
    "global.scope": "{images}枚の画像 · {layers}レイヤー",
    "global.scopeEmpty": "レイヤーがありません",
    "global.chip": "グローバル · {layers}",
    "global.help": "有効にすると、現在のレイヤーのスタイルをキュー全体と新しいレイヤーに適用します。ブラシと描画範囲は変更されません。",
  },
  zh: {
    "global.title": "全局",
    "global.scope": "{images} 张图片 · {layers} 个图层",
    "global.scopeEmpty": "暂无图层",
    "global.chip": "全局 · {layers}",
    "global.help": "启用后，当前图层的样式会应用到整个队列和新建图层。画笔和已绘制区域不受影响。",
  },
};
for (const language of Object.keys(GLOBAL_UI_COPY)) Object.assign(ADDITIONAL_TRANSLATIONS[language], GLOBAL_UI_COPY[language]);

const languageStorage = typeof localStorage === "undefined" ? null : localStorage;

export let currentLanguage = languageStorage?.getItem("censor-station-language") || "es";
if (!TRANSLATIONS[currentLanguage]) currentLanguage = "es";

export function t(key, values = {}) {
  let text = TRANSLATIONS[currentLanguage][key] || ADDITIONAL_TRANSLATIONS[currentLanguage]?.[key] || TRANSLATIONS.es[key] || ADDITIONAL_TRANSLATIONS.es[key] || key;
  return Object.entries(values).reduce((result, [name, value]) => result.replaceAll(`{${name}}`, String(value)), text);
}



export function setLanguage(next) {

  currentLanguage = TRANSLATIONS[next] ? next : "es";

  languageStorage?.setItem("censor-station-language", currentLanguage);

  return currentLanguage;

}

const TRACKING_COPY = {
  en: ["FRAME TRACKING", "Carries the marked area to the other frames and lets it adjust itself. Check the result.", "Direction", "Both directions", "Forward", "Backward", "Method", "Follow motion", "Fixed position", "First frame", "Last frame", "Propagate layer", "Undo propagation", "Processing {done}/{total} · frame {frame}", "Added {count} layers. Stopped at frames: {frames}. Review the results.", "Added {count} layers. Have a look when you can.", "Propagation undone ({count} layers).", "Paint or select a nonempty area first.", "The range must include the current frame.", "Tracking failed: {message}", "Cancelled. {count} layers added — keep them or undo them, whatever you prefer.", "Tracking lost"],
  es: ["SEGUIMIENTO", "Lleva la zona marcada al resto de fotogramas y deja que se ajuste sola. Revisa el resultado.", "Dirección", "Ambas direcciones", "Adelante", "Atrás", "Método", "Seguir movimiento", "Posición fija", "Primer frame", "Último frame", "Propagar capa", "Deshacer propagación", "Procesando {done}/{total} · frame {frame}", "{count} capas añadidas. Se detuvo en los frames: {frames}. Revisa los resultados.", "{count} capas añadidas. Échales un vistazo cuando puedas.", "Propagación deshecha ({count} capas).", "Primero pinta o selecciona una zona con contenido.", "El rango debe incluir el frame actual.", "Falló el seguimiento: {message}", "Cancelado. Añadí {count} capas; quédate con ellas o deshazlas, como prefieras.", "Seguimiento perdido"],
  ja: ["フレーム追跡", "選択した範囲を他のフレームにも広げ、自動で調整します。結果を確認してください。", "方向", "両方向", "前へ", "後ろへ", "方法", "動きを追跡", "固定位置", "開始フレーム", "終了フレーム", "レイヤーを伝播", "伝播を元に戻す", "処理中 {done}/{total} · フレーム {frame}", "{count}レイヤー追加。停止フレーム: {frames}。確認してください。", "{count}レイヤー追加。時間のあるときに見てみてください。", "伝播を元に戻しました（{count} レイヤー）。", "先に範囲を描画または選択してください。", "範囲には現在のフレームを含めてください。", "追跡失敗: {message}", "キャンセルしました。{count}レイヤー追加済みです。残すか元に戻すか、お好みでどうぞ。", "追跡が失われました"],
  zh: ["帧追踪", "把标记的区域扩展到其他帧并自动调整。请检查结果。", "方向", "双向", "向前", "向后", "方法", "跟随运动", "固定位置", "起始帧", "结束帧", "传播图层", "撤销传播", "处理中 {done}/{total} · 帧 {frame}", "已添加 {count} 个图层。停止帧：{frames}。请检查结果。", "已添加 {count} 个图层，有空时看看吧。", "已撤销传播（{count} 个图层）。", "请先绘制或选择非空区域。", "范围必须包含当前帧。", "追踪失败：{message}", "已取消，添加了 {count} 个图层。想留着或者撤销都可以。", "追踪丢失"],
};
const TRACKING_KEYS = ["title", "help", "direction", "both", "forward", "backward", "method", "motion", "fixed", "start", "end", "run", "undo", "progress", "stopped", "done", "undone", "empty", "range", "error", "cancelled", "lost"];
for (const [language, copy] of Object.entries(TRACKING_COPY)) {
  TRACKING_KEYS.forEach((key, index) => { TRANSLATIONS[language][`tracking.${key}`] = copy[index]; });
}
const TRACKING_SNAP_LABELS = {
  en: "Snap to analyzed detections",
  es: "Ajustar a detecciones analizadas",
  ja: "解析済み検出に合わせる",
  zh: "对齐到已分析检测",
};
for (const [language, label] of Object.entries(TRACKING_SNAP_LABELS)) {
  TRANSLATIONS[language]["tracking.snapDetections"] = label;
}

// WebGPU can exist and still refuse to run the model (no shader-f16, or a
// driver that will not compile the pipeline). The browser then falls back to
// the CPU, which works everywhere but is much slower, and says so.
const TRACKING_SAM2_WASM = {
  en: "This browser cannot run SAM 2 on the GPU, so it runs on the CPU. Tracking will be slow.",
  es: "Este navegador no puede ejecutar SAM 2 en la GPU, así que va en la CPU. El seguimiento será lento.",
  ja: "このブラウザではSAM 2をGPUで実行できないため、CPUで実行します。追跡は遅くなります。",
  zh: "此浏览器无法在 GPU 上运行 SAM 2，因此改用 CPU。跟踪会比较慢。",
};
for (const [language, label] of Object.entries(TRACKING_SAM2_WASM)) {
  TRANSLATIONS[language]["tracking.sam2Wasm"] = label;
}

// The mask left the subject: stop rather than paint the whole body. The
// reason stays in the console; the notice only says what to do next.
const TRACKING_SAM2_STOPPED = {
  en: "Tracking stopped at frame {frame}. Repaint the area whenever you're ready.",
  es: "El seguimiento se detuvo en el frame {frame}. Repinta la zona cuando quieras.",
  ja: "フレーム {frame} で追跡が止まりました。準備ができたら範囲を描き直してください。",
  zh: "在第 {frame} 帧追踪停下来了，准备好后重新绘制区域就好。",
};
for (const [language, label] of Object.entries(TRACKING_SAM2_STOPPED)) {
  TRANSLATIONS[language]["tracking.sam2Stopped"] = label;
}

// The bar carries the progress; these lines only say what it is doing.
const TRACKING_METER = {
  en: { running: "Following the subject…", stopped: "Paused: repaint this frame whenever you like", done: "Finished" },
  es: { running: "Siguiendo el objeto…", stopped: "En pausa: repinta este frame cuando quieras", done: "Terminado" },
  ja: { running: "対象を追跡中…", stopped: "一時停止中: 準備ができたらこのフレームを描き直してください", done: "完了" },
  zh: { running: "正在跟随目标…", stopped: "已暂停：准备好后重新绘制此帧即可", done: "完成" },
};
for (const [language, labels] of Object.entries(TRACKING_METER)) {
  TRANSLATIONS[language]["tracking.meterRunning"] = labels.running;
  TRANSLATIONS[language]["tracking.meterStopped"] = labels.stopped;
  TRANSLATIONS[language]["tracking.meterDone"] = labels.done;
}

// The mask ended up somewhere the detector does not see this object.
const TRACKING_REASON_ELSEWHERE = {
  en: "it landed outside the detected object",
  es: "se fue a otra zona del frame",
  ja: "検出された対象の外に移動しました",
  zh: "它移到了检测到的目标之外",
};
for (const [language, label] of Object.entries(TRACKING_REASON_ELSEWHERE)) {
  TRANSLATIONS[language]["tracking.reasonElsewhere"] = label;
}

const reviewCopy = {
  es: [
    "Hay {count} fotogramas sin máscara visible o con seguimiento perdido. Revisa {name}, fotograma {frame}. ¿Exportar de todos modos? Pulsa Cancelar para revisarlo.",
    "Encontré ediciones locales para los archivos que abriste. ¿Recuperar las máscaras y el progreso de revisión?",
    "No se pudo guardar o recuperar el borrador local. Mantén esta pestaña abierta.",
  ],
  en: [
    "{count} frames have no visible mask or lost tracking. Check {name}, frame {frame}. Export anyway? Cancel to review.",
    "Local edits found for the files you opened. Restore masks and review progress?",
    "Could not save or load the local draft. Keep this tab open.",
  ],
  ja: [
    "マスク未表示または追跡失敗のフレームが{count}件あります。{name}のフレーム{frame}を確認してください。このまま出力しますか？キャンセルで確認します。",
    "ローカルに保存されたマスクと確認状況を復元しますか？",
    "下書きを保存または読み込めません。このタブを開いたままにしてください。",
  ],
  zh: [
    "有 {count} 帧没有可见蒙版或跟踪丢失。请检查 {name} 第 {frame} 帧。仍要导出吗？取消可查看。",
    "发现已打开文件的本地编辑记录。恢复蒙版和审核进度吗？",
    "无法保存或加载本地草稿。请保持此标签页打开。",
  ],
};
for (const [language, [warning, restore, storage]] of Object.entries(reviewCopy)) {
  Object.assign(TRANSLATIONS[language], { "review.export": warning, "review.restore": restore, "review.storage": storage });
}

// Interactive mode: paint a mask on one frame, lift the mouse, move on.
const INTERACTIVE_TRACKING_COPY = {
  en: {
    "tracking.mode": "Mode",
    "tracking.modeAuto": "Precise (SAM 2)",
    "tracking.advanced": "Advanced",
    "tracking.all": "Track all visible layers",
    "tracking.keyframe": "Protect this layer as a keyframe",
    "tracking.idle": "Idle",
    "tracking.modeFast": "Fast (motion)",
    "notice.modelUnloadFailed": "Could not unload all models.",
    "controls.globalMaskPadding": "Extra margin for all masks",
    "tracking.modeInteractive": "Interactive (paint frame by frame)",
    "tracking.skipFrame": "Skip frame",
    "tracking.interactiveStart": "Start",
    "tracking.interactiveStop": "Stop interactive",
    "tracking.interactiveStarted": "Interactive mode: paint the area, then lift the mouse to move to the next frame. Use “Skip frame” to leave one untouched.",
    "tracking.interactiveHint": "Painted. Moved to the next frame; paint again or skip.",
    "tracking.interactiveStopped": "Interactive mode stopped.",
    "tracking.interactiveDone": "Interactive pass finished. Review the frames and save when ready.",
  },
  es: {
    "tracking.mode": "Modo",
    "tracking.modeAuto": "Preciso (SAM 2)",
    "tracking.advanced": "Opciones avanzadas",
    "tracking.all": "Seguir todas las capas visibles",
    "tracking.keyframe": "Proteger esta capa como fotograma clave",
    "tracking.idle": "En espera",
    "tracking.modeFast": "Rápido (movimiento)",
    "notice.modelUnloadFailed": "No se pudieron liberar todos los modelos.",
    "controls.globalMaskPadding": "Margen extra global",
    "tracking.modeInteractive": "Interactivo (pintar frame a frame)",
    "tracking.skipFrame": "Omitir frame",
    "tracking.interactiveStart": "Iniciar",
    "tracking.interactiveStop": "Detener interactivo",
    "tracking.interactiveStarted": "Modo interactivo: pinta la zona y levanta el mouse para pasar al siguiente frame. Usa «Omitir frame» para dejar uno sin tocar.",
    "tracking.interactiveHint": "Pintado. Pasé al siguiente frame; pinta de nuevo o omite.",
    "tracking.interactiveStopped": "Modo interactivo detenido.",
    "tracking.interactiveDone": "Pase interactivo terminado. Revisa los frames y guarda cuando estés listo.",
  },
  ja: {
    "tracking.mode": "モード",
    "tracking.modeAuto": "高精度 (SAM 2)",
    "tracking.advanced": "詳細設定",
    "tracking.all": "表示中の全レイヤーを追跡",
    "tracking.keyframe": "このレイヤーをキーフレームとして保護",
    "tracking.idle": "待機中",
    "tracking.modeFast": "高速 (動き)",
    "notice.modelUnloadFailed": "すべてのモデルを解放できませんでした。",
    "controls.globalMaskPadding": "全マスクの追加余白",
    "tracking.modeInteractive": "インタラクティブ (フレームごとに描画)",
    "tracking.skipFrame": "フレームをスキップ",
    "tracking.interactiveStart": "開始",
    "tracking.interactiveStop": "インタラクティブ停止",
    "tracking.interactiveStarted": "インタラクティブモード: 範囲を描いてマウスを離すと次のフレームへ進みます。「フレームをスキップ」で未処理のままにできます。",
    "tracking.interactiveHint": "描画しました。次のフレームへ進みました。もう一度描くかスキップしてください。",
    "tracking.interactiveStopped": "インタラクティブモードを停止しました。",
    "tracking.interactiveDone": "インタラクティブ処理が完了しました。フレームを確認し、準備ができたら保存してください。",
  },
  zh: {
    "tracking.mode": "模式",
    "tracking.modeAuto": "精确 (SAM 2)",
    "tracking.advanced": "高级选项",
    "tracking.all": "跟踪所有可见图层",
    "tracking.keyframe": "将此图层保护为关键帧",
    "tracking.idle": "空闲",
    "tracking.modeFast": "快速 (运动)",
    "notice.modelUnloadFailed": "未能释放所有模型。",
    "controls.globalMaskPadding": "所有蒙版的额外边距",
    "tracking.modeInteractive": "交互 (逐帧绘制)",
    "tracking.skipFrame": "跳过帧",
    "tracking.interactiveStart": "开始",
    "tracking.interactiveStop": "停止交互",
    "tracking.interactiveStarted": "交互模式：绘制区域后松开鼠标即可进入下一帧。使用「跳过帧」可保持某帧不处理。",
    "tracking.interactiveHint": "已绘制。已移动到下一帧；请继续绘制或跳过。",
    "tracking.interactiveStopped": "交互模式已停止。",
    "tracking.interactiveDone": "交互处理完成。请检查帧，准备好后保存。",
  },
};
for (const [language, copy] of Object.entries(INTERACTIVE_TRACKING_COPY)) {
  Object.assign(TRANSLATIONS[language], copy);
}

// Overlay on the frame where the run lost the subject.
const TRACKING_LOST_OVERLAY = {
  en: { title: "TRACKING PAUSED", hint: "Paint the area on this frame and carry on whenever you like." },
  es: { title: "SEGUIMIENTO EN PAUSA", hint: "Repinta la zona en este frame y seguimos cuando quieras." },
  ja: { title: "追跡を一時停止", hint: "このフレームで範囲を描き直せば、いつでも続きを追跡できます。" },
  zh: { title: "追踪已暂停", hint: "在这一帧重新绘制区域，随时可以继续跟踪。" },
};
for (const [language, labels] of Object.entries(TRACKING_LOST_OVERLAY)) {
  TRANSLATIONS[language]["tracking.lostTitle"] = labels.title;
  TRANSLATIONS[language]["tracking.lostHint"] = labels.hint;
}

// Why the run stopped, as a short clause.
const TRACKING_STOP_REASONS = {
  en: { noMask: "no outline came back", scene: "the scene changed", weak: "the confidence dropped" },
  es: { noMask: "no volvió ningún contorno", scene: "la escena cambió", weak: "la confianza bajó" },
  ja: { noMask: "輪郭が返ってきませんでした", scene: "シーンが変わりました", weak: "信頼度が下がりました" },
  zh: { noMask: "没有返回轮廓", scene: "场景发生了变化", weak: "置信度下降" },
};
for (const [language, labels] of Object.entries(TRACKING_STOP_REASONS)) {
  TRANSLATIONS[language]["tracking.reasonNoMask"] = labels.noMask;
  TRANSLATIONS[language]["tracking.reasonScene"] = labels.scene;
  TRANSLATIONS[language]["tracking.reasonWeak"] = labels.weak;
}

// Stop messages: tracking halts instead of dragging a mask that no longer fits,
// and the user is asked to repaint the mask on that frame.
const TRACKING_STOP_COPY = {
  en: ["Added {count} layers. Tracking stopped at frame {frame} — repaint the area there and press start whenever you like.",
    "the scene changed", "not enough confidence"],
  es: ["{count} capas añadidas. El seguimiento se detuvo en el frame {frame}; repinta la zona y dale a Iniciar cuando quieras.",
    "la escena cambió", "no hay confianza suficiente"],
  ja: ["{count}レイヤー追加。フレーム {frame} で追跡が止まりました。そのフレームで範囲を描いて、準備ができたら「開始」を押してください。",
    "シーンが切り替わりました", "信頼度が不足しています"],
  zh: ["已添加 {count} 个图层。在第 {frame} 帧追踪停下来了，重新绘制区域后随时可以点开始。",
    "场景已切换", "置信度不足"],
};
for (const [language, copy] of Object.entries(TRACKING_STOP_COPY)) {
  TRANSLATIONS[language]["tracking.renew"] = copy[0];
  TRANSLATIONS[language]["tracking.reasonScene"] = copy[1];
  TRANSLATIONS[language]["tracking.reasonWeak"] = copy[2];
}

// Reseed summary: the outline is refreshed from a detection every N frames
// and the drift of the frames in between is corrected.
const TRACKING_RESEED_COPY = {
  en: "Outline refreshed {count}x, {corrected} earlier layers corrected.",
  es: "Contorno renovado {count}x, {corrected} capas anteriores corregidas.",
  ja: "輪郭を {count} 回更新し、{corrected} レイヤーを補正しました。",
  zh: "轮廓已刷新 {count} 次，修正了 {corrected} 个图层。",
};
for (const [language, label] of Object.entries(TRACKING_RESEED_COPY)) {
  TRANSLATIONS[language]["tracking.reseeded"] = label;
}

// SAM 2 progress and summary. The neural tracker replaces the flow loop
// whenever the CUDA environment is installed.
const TRACKING_SAM2_COPY = {
  en: ["SAM 2 · frame {frame} of {total}", "SAM 2 neural tracking on {count} frames."],
  es: ["SAM 2 · frame {frame} de {total}", "Seguimiento neural SAM 2 en {count} frames."],
  ja: ["SAM 2 · フレーム {frame}/{total}", "SAM 2 で {count} フレームを追跡しました。"],
  zh: ["SAM 2 · 帧 {frame}/{total}", "SAM 2 追踪了 {count} 帧。"],
};
for (const [language, copy] of Object.entries(TRACKING_SAM2_COPY)) {
  TRANSLATIONS[language]["tracking.sam2"] = copy[0];
  TRANSLATIONS[language]["tracking.sam2Done"] = copy[1];
}

// Why the neural pass did not run: the summary says it instead of hiding it.
const TRACKING_SAM2_STATUS = {
  en: ["I could not finish the tracking: {message}.", "SAM 2 is not available in this mode."],
  es: ["No pude terminar el seguimiento: {message}.", "SAM 2 no está disponible en este modo."],
  ja: ["追跡を最後までできませんでした: {message}。", "このモードでは SAM 2 を使えません。"],
  zh: ["追踪没能做完：{message}。", "此模式不支持 SAM 2。"],
};
for (const [language, copy] of Object.entries(TRACKING_SAM2_STATUS)) {
  TRANSLATIONS[language]["tracking.sam2Failed"] = copy[0];
  TRANSLATIONS[language]["tracking.sam2Off"] = copy[1];
}

// The predictor answered but produced no usable outline at all.
const TRACKING_SAM2_EMPTY = {
  en: "I lost sight of the subject",
  es: "perdí de vista al sujeto",
  ja: "被写体を見失いました",
  zh: "跟丢了主体",
};
for (const [language, label] of Object.entries(TRACKING_SAM2_EMPTY)) {
  TRANSLATIONS[language]["tracking.sam2Empty"] = label;
}

// A stop reason the flow tracker can hit mid-run: the outline lost its area.
const TRACKING_EMPTY_REASON = {
  en: "the mask lost its area",
  es: "la máscara quedó sin área",
  ja: "マスクの面積が失われました",
  zh: "蒙版失去了面积",
};
for (const [language, label] of Object.entries(TRACKING_EMPTY_REASON)) {
  TRANSLATIONS[language]["tracking.reasonEmpty"] = label;
}
