// ExtendScript host for TikTok Optimizer After Effects CEP Panel

function _jsonEscape(str) {
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function getActiveCompInfo() {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"No active composition"}';
    }
    var fps = Math.round((1 / comp.frameDuration) * 100) / 100;
    var dur = Math.round(comp.duration * 100) / 100;
    return '{' +
      '"ok":true,' +
      '"name":"' + _jsonEscape(comp.name) + '",' +
      '"width":' + comp.width + ',' +
      '"height":' + comp.height + ',' +
      '"fps":' + fps + ',' +
      '"duration":' + dur +
      '}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function createTikTokComp(width, height, fps) {
  try {
    app.beginUndoGroup("Create TikTok Comp");
    var name = "TikTok_" + width + "x" + height + "_" + fps + "fps";
    var comp = app.project.items.addComp(name, width, height, 1.0, 15.0, fps);
    comp.openInViewer();
    app.endUndoGroup();
    return '{"ok":true,"name":"' + _jsonEscape(comp.name) + '"}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function setActiveComp60fps() {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"No active composition selected"}';
    }
    app.beginUndoGroup("Set 60fps for TikTok");
    comp.frameRate = 60;
    app.endUndoGroup();
    return '{"ok":true,"fps":60}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function setActiveComp9x16() {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"No active composition selected"}';
    }
    app.beginUndoGroup("Set 9:16 (1080x1920)");
    comp.width = 1080;
    comp.height = 1920;
    app.endUndoGroup();
    return '{"ok":true,"width":1080,"height":1920}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function fitSelectedLayersToFrame() {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"No active composition"}';
    }
    var layers = comp.selectedLayers;
    if (!layers || layers.length === 0) {
      return '{"ok":false,"error":"กรุณาเลือก Layer ก่อน"}';
    }
    app.beginUndoGroup("Fit Layers to 9:16");
    for (var i = 0; i < layers.length; i++) {
      var l = layers[i];
      var rect = l.sourceRectAtTime(comp.time, false);
      if (rect && rect.width > 0 && rect.height > 0) {
        var sx = (comp.width / rect.width) * 100;
        var sy = (comp.height / rect.height) * 100;
        var s = Math.max(sx, sy);
        l.property("Scale").setValue([s, s]);
        l.property("Position").setValue([comp.width / 2, comp.height / 2]);
      }
    }
    app.endUndoGroup();
    return '{"ok":true,"count":' + layers.length + '}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function addTikTokSafeGuide() {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"No active composition"}';
    }
    app.beginUndoGroup("Add TikTok Safe Zone Guide");
    var existing = comp.layer("TikTok_Safe_Guide");
    if (existing) existing.remove();
    var shapeLayer = comp.layers.addShape();
    shapeLayer.name = "TikTok_Safe_Guide";
    shapeLayer.guideLayer = true;
    shapeLayer.locked = true;
    var contents = shapeLayer.property("Contents");
    var rectGroup = contents.addProperty("ADBE Vector Group");
    var rect = rectGroup.property("Contents").addProperty("ADBE Vector Shape - Rect");
    rect.property("Size").setValue([comp.width * 0.82, comp.height * 0.72]);
    rect.property("Position").setValue([0, -comp.height * 0.04]);
    var stroke = rectGroup.property("Contents").addProperty("ADBE Vector Graphic - Stroke");
    stroke.property("Color").setValue([1, 1, 1]);
    stroke.property("Stroke Width").setValue(3);
    shapeLayer.property("Opacity").setValue(45);
    app.endUndoGroup();
    return '{"ok":true}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function enableSmoothLayers() {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"No active composition"}';
    }
    var layers = comp.selectedLayers;
    if (!layers || layers.length === 0) {
      return '{"ok":false,"error":"กรุณาเลือก Layer ก่อน"}';
    }
    app.beginUndoGroup("Enable Motion Blur & Frame Blending");
    comp.motionBlur = true;
    comp.frameBlending = true;
    for (var i = 0; i < layers.length; i++) {
      layers[i].motionBlur = true;
      if (layers[i].canSetTimeRemapEnabled) {
        layers[i].frameBlendingType = FrameBlendingType.PIXEL_MOTION;
      }
    }
    app.endUndoGroup();
    return '{"ok":true,"count":' + layers.length + '}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function queueActiveCompAndRender(outputDirPath) {
  try {
    var comp = app.project.activeItem;
    if (!comp || !(comp instanceof CompItem)) {
      return '{"ok":false,"error":"กรุณาเลือก Composition ก่อนกด Render"}';
    }
    var rqItem = app.project.renderQueue.items.add(comp);
    var om = rqItem.outputModule(1);
    var safeName = comp.name.replace(/[^a-zA-Z0-9_\-]/g, "_") + "_raw.mov";
    var outFile = new File(outputDirPath + "/" + safeName);
    om.file = outFile;
    app.project.renderQueue.render();
    if (rqItem.status === RQItemStatus.DONE && om.file) {
      return '{"ok":true,"file":"' + _jsonEscape(om.file.fsName) + '"}';
    }
    return '{"ok":false,"error":"Render did not complete"}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}

function getLastRenderedFile() {
  try {
    var rq = app.project.renderQueue;
    for (var i = rq.numItems; i >= 1; i--) {
      var item = rq.item(i);
      if (item.status === RQItemStatus.DONE && item.numOutputModules >= 1) {
        var f = item.outputModule(1).file;
        if (f && f.exists) {
          return '{"ok":true,"file":"' + _jsonEscape(f.fsName) + '"}';
        }
      }
    }
    return '{"ok":false,"error":"ไม่พบไฟล์ที่เพิ่ง Render เสร็จใน Render Queue"}';
  } catch (e) {
    return '{"ok":false,"error":"' + _jsonEscape(e.toString()) + '"}';
  }
}
