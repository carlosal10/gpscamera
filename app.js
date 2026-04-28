"use strict";

const MAX_OUTPUT_EDGE = 3600;
const TILE_SIZE = 256;

const $ = (selector) => document.querySelector(selector);

const els = {
  status: $("#status"),
  locationHint: $("#locationHint"),
  permissionPanel: $("#permissionPanel"),
  permissionBrowser: $("#permissionBrowser"),
  permissionSteps: $("#permissionSteps"),
  photoInput: $("#photoInput"),
  cameraPreview: $("#cameraPreview"),
  latInput: $("#latInput"),
  lngInput: $("#lngInput"),
  placeInput: $("#placeInput"),
  dateTimeInput: $("#dateTimeInput"),
  styleSelect: $("#styleSelect"),
  positionSelect: $("#positionSelect"),
  zoomInput: $("#zoomInput"),
  mapToggle: $("#mapToggle"),
  coordsToggle: $("#coordsToggle"),
  accuracyToggle: $("#accuracyToggle"),
  locateButton: $("#locateButton"),
  cameraButton: $("#cameraButton"),
  captureButton: $("#captureButton"),
  stopCameraButton: $("#stopCameraButton"),
  addressButton: $("#addressButton"),
  retryPermissionButton: $("#retryPermissionButton"),
  openSettingsButton: $("#openSettingsButton"),
  copyUrlButton: $("#copyUrlButton"),
  saveButton: $("#saveButton"),
  downloadButton: $("#downloadButton"),
  resetButton: $("#resetButton"),
  canvasShell: $("#canvasShell"),
  previewCanvas: $("#previewCanvas")
};

const state = {
  photo: null,
  photoName: "photo",
  sourceType: "uploaded",
  capturedAt: null,
  cameraStream: null,
  objectUrl: "",
  accuracy: "",
  renderTimer: 0,
  renderToken: 0,
  mapKey: "",
  mapCanvas: null,
  lastBlobUrl: ""
};

function init() {
  els.dateTimeInput.value = toDateTimeLocalValue(new Date());
  renderPlaceholder();
  bindEvents();
  updateExportButtons();

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function bindEvents() {
  els.photoInput.addEventListener("change", handlePhotoInput);
  els.cameraButton.addEventListener("click", startCamera);
  els.captureButton.addEventListener("click", captureCameraPhoto);
  els.stopCameraButton.addEventListener("click", stopCamera);
  els.locateButton.addEventListener("click", useCurrentLocation);
  els.addressButton.addEventListener("click", lookupAddress);
  els.retryPermissionButton.addEventListener("click", useCurrentLocation);
  els.openSettingsButton.addEventListener("click", openLocationSettings);
  els.copyUrlButton.addEventListener("click", copyAppUrl);
  els.saveButton.addEventListener("click", saveImage);
  els.downloadButton.addEventListener("click", downloadImage);
  els.resetButton.addEventListener("click", resetPhoto);

  [
    els.latInput,
    els.lngInput,
    els.placeInput,
    els.dateTimeInput,
    els.styleSelect,
    els.positionSelect,
    els.zoomInput,
    els.mapToggle,
    els.coordsToggle,
    els.accuracyToggle
  ].forEach((control) => {
    control.addEventListener("input", scheduleRender);
    control.addEventListener("change", scheduleRender);
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    els.canvasShell.addEventListener(eventName, (event) => {
      event.preventDefault();
      els.canvasShell.classList.add("dragging");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    els.canvasShell.addEventListener(eventName, () => {
      els.canvasShell.classList.remove("dragging");
    });
  });

  els.canvasShell.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = [...event.dataTransfer.files].find((item) => item.type.startsWith("image/"));
    if (file) {
      loadPhoto(file, { sourceType: "uploaded", capturedAt: null });
    }
  });
}

function handlePhotoInput(event) {
  const file = event.target.files && event.target.files[0];
  if (file) {
    loadPhoto(file, { sourceType: "uploaded", capturedAt: null });
  }
}

function loadPhoto(file, options = {}) {
  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    state.photo = image;
    state.photoName = stripExtension(file.name) || "photo";
    state.sourceType = options.sourceType || "uploaded";
    state.capturedAt = options.capturedAt || null;
    state.objectUrl = objectUrl;
    setStatus("Photo loaded");
    updateExportButtons();
    render();
  };
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    setStatus("Could not open that image");
  };
  image.src = objectUrl;
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus("Camera is not available in this browser");
    return;
  }

  if (!window.isSecureContext) {
    setStatus("Camera needs localhost or HTTPS");
    showLocationHint("Open the app from http://127.0.0.1:5173/ so the browser can ask for camera permission.");
    return;
  }

  els.cameraButton.disabled = true;
  setStatus("Opening camera...");

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      }
    });

    state.cameraStream = stream;
    els.cameraPreview.srcObject = stream;
    els.cameraPreview.hidden = false;
    await els.cameraPreview.play();
    els.captureButton.disabled = false;
    els.stopCameraButton.disabled = false;
    setStatus("Camera ready");
  } catch (error) {
    els.cameraButton.disabled = false;
    setStatus((error && error.message) || "Could not open camera");
  }
}

async function captureCameraPhoto() {
  const video = els.cameraPreview;

  if (!state.cameraStream || !video.videoWidth || !video.videoHeight) {
    setStatus("Camera is not ready");
    return;
  }

  const capturedAt = new Date();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  els.captureButton.disabled = true;
  els.dateTimeInput.value = toDateTimeLocalValue(capturedAt);
  setStatus("Captured photo, adding GPS...");

  try {
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
    const file = new File([blob], `live-capture-${toDateTimeLocalValue(capturedAt).replace(/[-:T]/g, "")}.jpg`, {
      type: "image/jpeg",
      lastModified: capturedAt.getTime()
    });
    loadPhoto(file, { sourceType: "camera", capturedAt });
  } catch (error) {
    setStatus("Could not capture photo");
    els.captureButton.disabled = false;
    return;
  }

  try {
    const position = await readCurrentPosition();
    applyPosition(position);
    hideLocationHint();
    setStatus("Live photo captured with GPS");
    await lookupAddress({ silent: true });
  } catch (error) {
    handleLocationError(error);
  } finally {
    els.captureButton.disabled = !state.cameraStream;
    render();
  }
}

function stopCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((track) => track.stop());
    state.cameraStream = null;
  }

  els.cameraPreview.pause();
  els.cameraPreview.removeAttribute("src");
  els.cameraPreview.srcObject = null;
  els.cameraPreview.hidden = true;
  els.cameraButton.disabled = false;
  els.captureButton.disabled = true;
  els.stopCameraButton.disabled = true;
}

function resetPhoto() {
  stopCamera();
  state.photo = null;
  state.photoName = "photo";
  state.sourceType = "uploaded";
  state.capturedAt = null;
  state.mapCanvas = null;
  state.mapKey = "";

  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = "";
  }

  if (state.lastBlobUrl) {
    URL.revokeObjectURL(state.lastBlobUrl);
    state.lastBlobUrl = "";
  }

  els.photoInput.value = "";
  renderPlaceholder();
  updateExportButtons();
  setStatus("Ready");
}

function scheduleRender() {
  window.clearTimeout(state.renderTimer);
  state.renderTimer = window.setTimeout(render, 180);
}

async function render() {
  if (!state.photo) {
    renderPlaceholder();
    return;
  }

  const token = ++state.renderToken;
  const canvas = els.previewCanvas;
  const ctx = canvas.getContext("2d");
  const image = state.photo;
  const photoScale = Math.min(1, MAX_OUTPUT_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * photoScale));
  const height = Math.max(1, Math.round(image.naturalHeight * photoScale));

  canvas.width = width;
  canvas.height = height;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);

  const options = getStampOptions();
  let mapCanvas = null;

  if (options.showMap && options.hasLocation) {
    const stampBox = measureStamp(width, height, options.position);
    const mapSize = measureMap(stampBox, width, options.showMap);
    const nextMapKey = [
      options.lat.toFixed(5),
      options.lng.toFixed(5),
      options.zoom,
      Math.round(mapSize.width),
      Math.round(mapSize.height)
    ].join("|");

    if (state.mapKey !== nextMapKey || !state.mapCanvas) {
      state.mapKey = nextMapKey;
      state.mapCanvas = await buildMapCanvas(options.lat, options.lng, mapSize.width, mapSize.height, options.zoom);
    }

    if (token !== state.renderToken) {
      return;
    }

    mapCanvas = state.mapCanvas;
  }

  drawStamp(ctx, width, height, options, mapCanvas);
}

function renderPlaceholder() {
  const canvas = els.previewCanvas;
  const ctx = canvas.getContext("2d");
  const width = 1600;
  const height = 1000;

  canvas.width = width;
  canvas.height = height;

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#1b2a30");
  background.addColorStop(0.55, "#2d4144");
  background.addColorStop(1, "#3f4638");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  drawMapPattern(ctx, 0, 0, width, height, 0.18);

  const panelH = 230;
  const y = height - panelH;
  ctx.fillStyle = "rgba(10, 15, 18, 0.78)";
  ctx.fillRect(0, y, width, panelH);
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(0, y, 12, panelH);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 60px system-ui, sans-serif";
  ctx.fillText("GPS Photo Stamp", 70, y + 92);

  ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
  ctx.font = "500 32px system-ui, sans-serif";
  ctx.fillText("Upload a photo to preview the stamped export", 72, y + 148);
}

function getStampOptions() {
  const lat = Number.parseFloat(els.latInput.value);
  const lng = Number.parseFloat(els.lngInput.value);
  const timestamp = parseDateTime(els.dateTimeInput.value);

  return {
    lat,
    lng,
    hasLocation: Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180,
    place: els.placeInput.value.trim(),
    timestamp,
    style: els.styleSelect.value,
    position: els.positionSelect.value,
    zoom: Number.parseInt(els.zoomInput.value, 10) || 15,
    showMap: els.mapToggle.checked,
    showCoords: els.coordsToggle.checked,
    showAccuracy: els.accuracyToggle.checked,
    accuracy: state.accuracy,
    sourceBadge: getSourceBadge()
  };
}

function drawStamp(ctx, width, height, options, mapCanvas) {
  const stamp = measureStamp(width, height, options.position);
  const theme = getTheme(options.style);
  const scale = responsiveScale(width, height);
  const pad = clamp(Math.round(width * 0.024), 18 * scale, 46 * scale);
  const radius = Math.round(12 * scale);
  const mapBox = measureMap(stamp, width, options.showMap && Boolean(mapCanvas));

  ctx.save();
  ctx.fillStyle = theme.panel;
  ctx.fillRect(0, stamp.y, width, stamp.height);

  ctx.fillStyle = theme.accent;
  ctx.fillRect(0, stamp.y, Math.max(7 * scale, width * 0.006), stamp.height);

  let textX = pad + Math.max(7 * scale, width * 0.006);
  const textY = stamp.y + pad;
  const innerHeight = stamp.height - pad * 2;

  if (mapCanvas) {
    const mapX = textX;
    const mapY = stamp.y + pad;
    ctx.save();
    roundRect(ctx, mapX, mapY, mapBox.width, mapBox.height, radius);
    ctx.clip();
    ctx.drawImage(mapCanvas, mapX, mapY, mapBox.width, mapBox.height);
    ctx.restore();

    ctx.strokeStyle = theme.mapBorder;
    ctx.lineWidth = Math.max(2, 2 * scale);
    roundRect(ctx, mapX, mapY, mapBox.width, mapBox.height, radius);
    ctx.stroke();
    textX = mapX + mapBox.width + pad;
  }

  const textMaxWidth = width - textX - pad;
  const eyebrowSize = clamp(width * 0.012, 12 * scale, 24 * scale);
  const titleSize = clamp(width * 0.026, 27 * scale, 60 * scale);
  const bodySize = clamp(width * 0.017, 18 * scale, 36 * scale);
  const smallSize = clamp(width * 0.014, 14 * scale, 28 * scale);
  const lineGap = Math.max(6 * scale, innerHeight * 0.035);

  let y = textY + eyebrowSize;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = theme.accent;
  ctx.font = `800 ${eyebrowSize}px system-ui, sans-serif`;
  drawEllipsizedText(ctx, `GPS PHOTO STAMP | ${options.sourceBadge}`, textX, y, textMaxWidth);

  y += titleSize + lineGap;
  ctx.fillStyle = theme.text;
  ctx.font = `850 ${titleSize}px system-ui, sans-serif`;
  drawEllipsizedText(ctx, options.place || "Pinned location", textX, y, textMaxWidth);

  y += bodySize + lineGap;
  ctx.fillStyle = theme.muted;
  ctx.font = `650 ${bodySize}px system-ui, sans-serif`;
  drawEllipsizedText(ctx, formatDateTime(options.timestamp), textX, y, textMaxWidth);

  if (options.showCoords) {
    y += smallSize + lineGap;
    ctx.fillStyle = theme.muted;
    ctx.font = `650 ${smallSize}px ui-monospace, "SFMono-Regular", Consolas, monospace`;
    drawEllipsizedText(ctx, formatCoordinates(options), textX, y, textMaxWidth);
  }

  if (options.showAccuracy && options.accuracy) {
    y += smallSize + lineGap;
    ctx.fillStyle = theme.muted;
    ctx.font = `650 ${smallSize}px system-ui, sans-serif`;
    drawEllipsizedText(ctx, `Accuracy ${options.accuracy}`, textX, y, textMaxWidth);
  }

  ctx.restore();
}

function measureStamp(width, height, position) {
  const scale = responsiveScale(width, height);
  const minHeight = 170 * scale;
  const maxHeight = height * 0.34;
  const measured = clamp(height * 0.22, minHeight, Math.max(minHeight, maxHeight));
  const stampHeight = Math.round(Math.min(height * 0.42, measured));
  return {
    x: 0,
    y: position === "top" ? 0 : height - stampHeight,
    width,
    height: stampHeight
  };
}

function measureMap(stamp, photoWidth, enabled) {
  if (!enabled) {
    return { width: 0, height: 0 };
  }

  const scale = responsiveScale(photoWidth, stamp.height);
  const pad = clamp(Math.round(photoWidth * 0.024), 18 * scale, 46 * scale);
  const height = Math.max(1, stamp.height - pad * 2);
  const width = Math.round(Math.min(height * 1.48, photoWidth * 0.34));
  return { width, height };
}

async function buildMapCanvas(lat, lng, width, height, zoom) {
  try {
    return await buildTileMapCanvas(lat, lng, width, height, zoom);
  } catch (error) {
    return buildFallbackMapCanvas(lat, lng, width, height);
  }
}

async function buildTileMapCanvas(lat, lng, width, height, zoom) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));

  const center = latLngToWorldPixel(lat, lng, zoom);
  const startX = center.x - canvas.width / 2;
  const startY = center.y - canvas.height / 2;
  const startTileX = Math.floor(startX / TILE_SIZE);
  const startTileY = Math.floor(startY / TILE_SIZE);
  const endTileX = Math.floor((startX + canvas.width) / TILE_SIZE);
  const endTileY = Math.floor((startY + canvas.height) / TILE_SIZE);
  const tileCount = 2 ** zoom;
  const jobs = [];

  ctx.fillStyle = "#dfe9e5";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let tileX = startTileX; tileX <= endTileX; tileX += 1) {
    for (let tileY = startTileY; tileY <= endTileY; tileY += 1) {
      if (tileY < 0 || tileY >= tileCount) {
        continue;
      }

      const wrappedX = ((tileX % tileCount) + tileCount) % tileCount;
      const url = `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${tileY}.png`;
      const dx = Math.round(tileX * TILE_SIZE - startX);
      const dy = Math.round(tileY * TILE_SIZE - startY);
      jobs.push(loadImage(url).then((image) => {
        ctx.drawImage(image, dx, dy, TILE_SIZE, TILE_SIZE);
      }));
    }
  }

  await Promise.all(jobs);
  drawMapPin(ctx, canvas.width / 2, canvas.height / 2, Math.max(16, canvas.height * 0.16));
  drawMapAttribution(ctx, canvas.width, canvas.height);
  return canvas;
}

function buildFallbackMapCanvas(lat, lng, width, height) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));

  ctx.fillStyle = "#dfe9e5";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawMapPattern(ctx, 0, 0, canvas.width, canvas.height, 1);

  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  ctx.fillRect(0, canvas.height - Math.max(30, canvas.height * 0.17), canvas.width, Math.max(30, canvas.height * 0.17));
  ctx.fillStyle = "#314144";
  ctx.font = `700 ${Math.max(10, canvas.width * 0.045)}px ui-monospace, Consolas, monospace`;
  ctx.fillText(`${lat.toFixed(5)}, ${lng.toFixed(5)}`, 8, canvas.height - 11);

  drawMapPin(ctx, canvas.width / 2, canvas.height / 2, Math.max(16, canvas.height * 0.16));
  return canvas;
}

function drawMapPattern(ctx, x, y, width, height, opacity) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineCap = "round";

  ctx.strokeStyle = "#b7c9c1";
  ctx.lineWidth = Math.max(2, width * 0.006);
  for (let i = -2; i < 8; i += 1) {
    ctx.beginPath();
    ctx.moveTo(x - width * 0.15, y + height * (i / 7));
    ctx.bezierCurveTo(
      x + width * 0.25,
      y + height * (i / 9),
      x + width * 0.55,
      y + height * ((i + 1.2) / 7),
      x + width * 1.12,
      y + height * ((i + 0.3) / 7)
    );
    ctx.stroke();
  }

  ctx.strokeStyle = "#f2f6f4";
  ctx.lineWidth = Math.max(4, width * 0.011);
  for (let i = 0; i < 6; i += 1) {
    ctx.beginPath();
    ctx.moveTo(x + width * (i / 5), y - height * 0.08);
    ctx.lineTo(x + width * ((i + 0.4) / 5), y + height * 1.08);
    ctx.stroke();
  }

  ctx.strokeStyle = "#d69646";
  ctx.lineWidth = Math.max(3, width * 0.008);
  ctx.beginPath();
  ctx.moveTo(x - width * 0.1, y + height * 0.72);
  ctx.bezierCurveTo(x + width * 0.24, y + height * 0.6, x + width * 0.45, y + height * 0.84, x + width * 1.08, y + height * 0.5);
  ctx.stroke();
  ctx.restore();
}

function drawMapPin(ctx, x, y, size) {
  const radius = size * 0.34;

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
  ctx.shadowBlur = size * 0.15;
  ctx.shadowOffsetY = size * 0.08;
  ctx.fillStyle = "#d93832";
  ctx.beginPath();
  ctx.arc(x, y - radius * 0.55, radius, Math.PI * 0.82, Math.PI * 2.18);
  ctx.lineTo(x, y + size * 0.58);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(x, y - radius * 0.55, radius * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMapAttribution(ctx, width, height) {
  const text = "OpenStreetMap";
  const fontSize = Math.max(8, Math.round(Math.min(width, height) * 0.075));
  const pad = Math.max(4, Math.round(fontSize * 0.45));

  ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
  const boxWidth = ctx.measureText(text).width + pad * 2;
  const boxHeight = fontSize + pad * 1.7;
  ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
  ctx.fillRect(width - boxWidth, height - boxHeight, boxWidth, boxHeight);
  ctx.fillStyle = "#25363a";
  ctx.fillText(text, width - boxWidth + pad, height - pad);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = window.setTimeout(() => {
      image.src = "";
      reject(new Error("Map tile timed out"));
    }, 6500);

    image.crossOrigin = "anonymous";
    image.onload = () => {
      window.clearTimeout(timeout);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error("Map tile failed"));
    };
    image.src = url;
  });
}

function latLngToWorldPixel(lat, lng, zoom) {
  const clampedLat = clamp(lat, -85.05112878, 85.05112878);
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * 2 ** zoom;
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale
  };
}

async function useCurrentLocation() {
  if (!navigator.geolocation) {
    setStatus("Location is not available in this browser");
    showLocationHint("This browser does not support GPS location. Enter latitude and longitude manually.");
    showPermissionPanel("unsupported");
    return;
  }

  if (!window.isSecureContext) {
    setStatus("Location needs localhost or HTTPS");
    showLocationHint("Open the app from http://127.0.0.1:5173/ so the browser can ask for location permission.");
    showPermissionPanel("insecure");
    return;
  }

  els.locateButton.disabled = true;
  setStatus("Requesting location permission...");
  showLocationHint("Your browser should show a Location permission prompt. Choose Allow to add GPS coordinates.");
  showPermissionPanel("prompt");

  const permissionState = await getGeolocationPermissionState();
  if (permissionState === "denied") {
    els.locateButton.disabled = false;
    setStatus("Location permission is blocked");
    showLocationHint("Location is blocked for this site. Click the site settings icon near the address bar, set Location to Allow, reload the app, then press Locate again.");
    showPermissionPanel("denied");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      applyPosition(position);
      setStatus("Location added");
      hideLocationHint();
      els.locateButton.disabled = false;
      await lookupAddress({ silent: true });
      render();
    },
    (error) => {
      els.locateButton.disabled = false;
      handleLocationError(error);
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 30000
    }
  );
}

function readCurrentPosition() {
  if (!navigator.geolocation) {
    return Promise.reject(new Error("Location is not available in this browser"));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 30000
    });
  });
}

function applyPosition(position) {
  const { latitude, longitude, accuracy } = position.coords;
  els.latInput.value = latitude.toFixed(6);
  els.lngInput.value = longitude.toFixed(6);
  state.accuracy = accuracy ? `${Math.round(accuracy)} m` : "";
}

async function getGeolocationPermissionState() {
  if (!navigator.permissions || !navigator.permissions.query) {
    return "unknown";
  }

  try {
    const permission = await navigator.permissions.query({ name: "geolocation" });
    return permission.state;
  } catch (error) {
    return "unknown";
  }
}

function handleLocationError(error) {
  if (error && error.code === error.PERMISSION_DENIED) {
    setStatus("Location permission denied");
    showLocationHint("The browser denied location access. Open the site settings icon near the address bar, allow Location, reload the page, then press Locate again.");
    showPermissionPanel("denied");
    return;
  }

  if (error && error.code === error.TIMEOUT) {
    setStatus("Location request timed out");
    showLocationHint("Try again near a window or enter latitude and longitude manually.");
    showPermissionPanel("timeout");
    return;
  }

  setStatus((error && error.message) || "Could not get location");
  showLocationHint("Location could not be detected. You can still type latitude and longitude manually.");
  showPermissionPanel("manual");
}

async function lookupAddress(options = {}) {
  const stamp = getStampOptions();
  if (!stamp.hasLocation) {
    setStatus("Enter valid GPS coordinates");
    return;
  }

  els.addressButton.disabled = true;
  if (!options.silent) {
    setStatus("Finding address...");
  }

  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      lat: String(stamp.lat),
      lon: String(stamp.lng)
    });
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: { Accept: "application/json" }
    });

    if (!response.ok) {
      throw new Error("Address lookup failed");
    }

    const data = await response.json();
    const address = data.display_name || data.name || "";
    if (address) {
      els.placeInput.value = address;
      setStatus("Address added");
    } else if (!options.silent) {
      setStatus("No address found");
    }
  } catch (error) {
    if (!options.silent) {
      setStatus("Address lookup failed");
    }
  } finally {
    els.addressButton.disabled = false;
    render();
  }
}

async function saveImage() {
  if (!state.photo) {
    setStatus("Choose a photo first");
    return;
  }

  let blob;
  const fileName = buildFileName();

  try {
    await render();
    blob = await canvasToJpegBlob();
  } catch (error) {
    setStatus("Could not create image");
    return;
  }

  if ("showSaveFilePicker" in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: "JPEG image",
            accept: { "image/jpeg": [".jpg", ".jpeg"] }
          }
        ]
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      setStatus("Image saved");
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        setStatus("Save canceled");
        return;
      }
    }
  }

  triggerDownload(blob, fileName);
  setStatus("Image downloaded");
}

async function downloadImage() {
  if (!state.photo) {
    setStatus("Choose a photo first");
    return;
  }

  let blob;

  try {
    await render();
    blob = await canvasToJpegBlob();
  } catch (error) {
    setStatus("Could not create image");
    return;
  }

  triggerDownload(blob, buildFileName());
  setStatus("Image downloaded");
}

function canvasToJpegBlob() {
  return canvasToBlob(els.previewCanvas, "image/jpeg", 0.92);
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Could not create image"));
        }
      }, type, quality);
    } catch (error) {
      reject(error);
    }
  });
}

function triggerDownload(blob, fileName) {
  if (state.lastBlobUrl) {
    URL.revokeObjectURL(state.lastBlobUrl);
  }

  state.lastBlobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = state.lastBlobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function updateExportButtons() {
  const disabled = !state.photo;
  els.saveButton.disabled = disabled;
  els.downloadButton.disabled = disabled;
}

function getTheme(style) {
  if (style === "light") {
    return {
      panel: "rgba(255, 255, 255, 0.9)",
      text: "#141c1f",
      muted: "#3d4d52",
      accent: "#0b7f86",
      mapBorder: "rgba(20, 28, 31, 0.2)"
    };
  }

  if (style === "field") {
    return {
      panel: "rgba(28, 38, 31, 0.84)",
      text: "#fbfff7",
      muted: "rgba(248, 255, 244, 0.82)",
      accent: "#d98d25",
      mapBorder: "rgba(255, 255, 255, 0.22)"
    };
  }

  return {
    panel: "rgba(9, 14, 18, 0.82)",
    text: "#ffffff",
    muted: "rgba(255, 255, 255, 0.78)",
    accent: "#ffd166",
    mapBorder: "rgba(255, 255, 255, 0.28)"
  };
}

function getSourceBadge() {
  if (state.sourceType === "camera") {
    return "LIVE CAMERA CAPTURE";
  }

  return "UPLOADED PHOTO - STAMPED COPY";
}

function formatDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "Date and time not set";
  }

  const dateText = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "2-digit"
  }).format(date);
  const timeText = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short"
  }).format(date);

  return `${dateText} | ${timeText}`;
}

function formatCoordinates(options) {
  if (!options.hasLocation) {
    return "GPS not set";
  }

  const latHemisphere = options.lat >= 0 ? "N" : "S";
  const lngHemisphere = options.lng >= 0 ? "E" : "W";
  return `${Math.abs(options.lat).toFixed(6)} ${latHemisphere}, ${Math.abs(options.lng).toFixed(6)} ${lngHemisphere}`;
}

function parseDateTime(value) {
  if (!value) {
    return new Date();
  }
  return new Date(value);
}

function toDateTimeLocalValue(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function buildFileName() {
  const stamp = getStampOptions();
  const date = stamp.timestamp instanceof Date && !Number.isNaN(stamp.timestamp.getTime())
    ? stamp.timestamp
    : new Date();
  const local = toDateTimeLocalValue(date).replace(/[-:T]/g, "").slice(0, 12);
  return `${sanitizeFileName(state.photoName)}-gps-${local}.jpg`;
}

function sanitizeFileName(value) {
  return (value || "photo")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "photo";
}

function stripExtension(value) {
  return value.replace(/\.[^.]+$/, "");
}

function drawEllipsizedText(ctx, text, x, y, maxWidth) {
  const value = String(text || "");
  if (ctx.measureText(value).width <= maxWidth) {
    ctx.fillText(value, x, y);
    return;
  }

  const ellipsis = "...";
  let low = 0;
  let high = value.length;
  let best = ellipsis;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${value.slice(0, mid).trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  ctx.fillText(best, x, y);
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function responsiveScale(width, height) {
  return clamp(Math.min(width, height) / 900, 0.75, 2.8);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function setStatus(message) {
  els.status.textContent = message;
}

function showLocationHint(message) {
  els.locationHint.textContent = message;
  els.locationHint.hidden = false;
}

function hideLocationHint() {
  els.locationHint.hidden = true;
  els.permissionPanel.hidden = true;
}

function showPermissionPanel(reason) {
  const help = getBrowserLocationHelp(reason);
  els.permissionBrowser.textContent = help.summary;
  els.permissionSteps.replaceChildren(...help.steps.map((step) => {
    const item = document.createElement("li");
    item.textContent = step;
    return item;
  }));
  els.openSettingsButton.disabled = !help.settingsUrl;
  els.openSettingsButton.dataset.settingsUrl = help.settingsUrl;
  els.permissionPanel.hidden = false;
}

function getBrowserLocationHelp(reason) {
  const ua = navigator.userAgent;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
  const help = {
    summary: "Use the site settings in your browser, then retry location.",
    settingsUrl: "",
    steps: [
      "Click the site settings icon next to the address bar.",
      "Set Location to Allow for this app.",
      "Reload the page, then press Locate again."
    ]
  };

  if (reason === "insecure") {
    return {
      summary: "Location only works on localhost or HTTPS pages.",
      settingsUrl: "",
      steps: [
        "Open this app from http://127.0.0.1:5173/.",
        "Press Locate and choose Allow when the browser asks.",
        "If it still says blocked, change Location to Allow in the site settings."
      ]
    };
  }

  if (reason === "unsupported") {
    return {
      summary: "This browser cannot provide GPS location to the app.",
      settingsUrl: "",
      steps: [
        "Use a modern browser such as Chrome, Edge, Firefox, or Safari.",
        "Open the app again and press Locate.",
        "You can also enter latitude and longitude manually."
      ]
    };
  }

  if (/Edg\//.test(ua)) {
    help.summary = "Microsoft Edge location settings";
    help.settingsUrl = "edge://settings/content/location";
  } else if (/Firefox\//.test(ua) || /FxiOS\//.test(ua)) {
    help.summary = "Firefox location permissions";
    help.settingsUrl = "about:preferences#privacy";
    help.steps = [
      "Open Settings, then Privacy & Security.",
      "Find Permissions, then Location Settings.",
      "Allow this app URL, reload the page, then press Locate again."
    ];
  } else if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) {
    help.summary = "Chrome location settings";
    help.settingsUrl = "chrome://settings/content/location";
  } else if (/Safari\//.test(ua)) {
    help.summary = "Safari location permissions";
    help.steps = [
      "Open Safari settings for this website.",
      "Set Location to Allow.",
      "Reload the page, then press Locate again."
    ];
  }

  if (isMobile) {
    help.settingsUrl = "";
    help.steps = [
      "Tap the site settings icon or browser menu for this page.",
      "Open Permissions or Site settings, then set Location to Allow.",
      "If your phone blocks it globally, enable Location Services for the browser in system Settings.",
      "Return to the app and press Locate again."
    ];
  }

  if (reason === "prompt") {
    help.steps = [
      "Watch for the browser Location permission prompt.",
      "Choose Allow.",
      "If no prompt appears, use Settings below and set Location to Allow."
    ];
  }

  return help;
}

function openLocationSettings() {
  const settingsUrl = els.openSettingsButton.dataset.settingsUrl;

  if (!settingsUrl) {
    setStatus("Use the steps shown to allow location");
    return;
  }

  window.open(settingsUrl, "_blank", "noopener,noreferrer");
  setStatus("Opened browser location settings");
  showLocationHint(`If settings did not open, copy this into your address bar: ${settingsUrl}`);
}

async function copyAppUrl() {
  const url = window.location.href;

  try {
    await navigator.clipboard.writeText(url);
    setStatus("App URL copied");
  } catch (error) {
    setStatus("Copy failed");
    showLocationHint(`App URL: ${url}`);
  }
}

document.addEventListener("DOMContentLoaded", init);
