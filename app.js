const places = {
  origin: {
    input: document.querySelector("#origin-input"),
    button: document.querySelector('[data-place="origin"]'),
    selection: document.querySelector("#origin-selection"),
    suggestions: document.querySelector("#origin-suggestions"),
    selected: null,
    requestId: 0,
  },
  destination: {
    input: document.querySelector("#destination-input"),
    button: document.querySelector('[data-place="destination"]'),
    selection: document.querySelector("#destination-selection"),
    suggestions: document.querySelector("#destination-suggestions"),
    selected: null,
    requestId: 0,
  },
};

const calculateButton = document.querySelector("#calculate-button");
const statusMessage = document.querySelector("#status-message");
const resultCard = document.querySelector("#result-card");
const resultDistance = document.querySelector("#result-distance");
const resultRoute = document.querySelector("#result-route");
const mapLink = document.querySelector("#map-link");

let lastGeocodingRequest = 0;
let geocodingQueue = Promise.resolve();
let activeLookups = 0;

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("is-error", isError);
}

function updateCalculateButton() {
  calculateButton.disabled =
    !places.origin.selected || !places.destination.selected || activeLookups > 0;
}

function clearResult() {
  resultCard.hidden = true;
  mapLink.href = "#";
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function geocode(query) {
  const request = geocodingQueue.then(async () => {
    const delay = Math.max(0, 1000 - (Date.now() - lastGeocodingRequest));
    if (delay > 0) await wait(delay);

    lastGeocodingRequest = Date.now();
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q: query,
      format: "jsonv2",
      addressdetails: "1",
      limit: "5",
    });

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`장소 검색에 실패했습니다. (${response.status})`);
    }

    const results = await response.json();
    if (!Array.isArray(results)) {
      throw new Error("장소 검색 결과를 확인할 수 없습니다.");
    }

    return results;
  });
  geocodingQueue = request.then(
    () => undefined,
    () => undefined,
  );
  return request;
}

function selectPlace(key, place) {
  const entry = places[key];
  entry.selected = {
    lat: Number(place.lat),
    lon: Number(place.lon),
    name: place.display_name,
  };
  entry.selection.textContent = place.display_name;
  entry.selection.classList.add("is-selected");
  entry.suggestions.hidden = true;
  entry.suggestions.replaceChildren();
  clearResult();
  setStatus("");
  updateCalculateButton();
}

function renderSuggestions(key, results) {
  const entry = places[key];
  entry.suggestions.replaceChildren();

  for (const result of results) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "suggestion-option";
    option.textContent = result.display_name;
    option.addEventListener("click", () => selectPlace(key, result));
    entry.suggestions.append(option);
  }

  entry.suggestions.hidden = results.length === 0;
}

async function searchPlace(key) {
  const entry = places[key];
  const query = entry.input.value.trim();

  if (!query) {
    setStatus("검색할 장소를 입력해 주세요.", true);
    entry.input.focus();
    return;
  }

  entry.button.disabled = true;
  const requestId = ++entry.requestId;
  entry.selected = null;
  entry.selection.textContent = "장소를 검색하고 있습니다...";
  entry.selection.classList.remove("is-selected");
  entry.suggestions.hidden = true;
  clearResult();
  setStatus("장소를 검색하고 있습니다...");
  activeLookups += 1;
  updateCalculateButton();

  try {
    const results = await geocode(query);
    if (entry.requestId !== requestId) return;
    if (results.length === 0) {
      entry.selection.textContent = "검색 결과가 없습니다.";
      setStatus("다른 장소명이나 더 자세한 주소로 검색해 주세요.", true);
      return;
    }

    entry.selection.textContent = `${results.length}개의 검색 결과 중 장소를 선택해 주세요.`;
    renderSuggestions(key, results);
    setStatus("검색 결과에서 정확한 장소를 선택해 주세요.");
  } catch (error) {
    if (entry.requestId !== requestId) return;
    entry.selection.textContent = "장소 검색에 실패했습니다.";
    setStatus(
      error instanceof Error ? error.message : "장소 검색 중 오류가 발생했습니다.",
      true,
    );
  } finally {
    activeLookups -= 1;
    entry.button.disabled = false;
    updateCalculateButton();
  }
}

function formatDistance(meters) {
  if (meters < 1000) {
    return `${Math.round(meters).toLocaleString("ko-KR")} m`;
  }
  return `${(meters / 1000).toLocaleString("ko-KR", {
    maximumFractionDigits: 1,
  })} km`;
}

async function calculateDistance() {
  const origin = places.origin.selected;
  const destination = places.destination.selected;
  if (!origin || !destination) return;

  calculateButton.disabled = true;
  clearResult();
  setStatus("자동차 경로를 확인하고 있습니다...");

  const coordinates = `${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
  const url = new URL(
    `https://router.project-osrm.org/route/v1/driving/${coordinates}`,
  );
  url.search = new URLSearchParams({
    overview: "false",
    alternatives: "false",
    steps: "false",
  });

  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`경로 조회에 실패했습니다. (${response.status})`);
    }

    const data = await response.json();
    const route = data.routes?.[0];
    if (data.code !== "Ok" || !route || !Number.isFinite(route.distance)) {
      throw new Error("두 장소 사이의 자동차 경로를 찾을 수 없습니다.");
    }

    resultDistance.textContent = formatDistance(route.distance);
    resultRoute.replaceChildren();
    const originName = document.createElement("span");
    originName.textContent = origin.name;
    const arrow = document.createElement("b");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    const destinationName = document.createElement("span");
    destinationName.textContent = destination.name;
    resultRoute.append(originName, arrow, destinationName);

    const mapParameters = new URLSearchParams({
      engine: "fossgis_osrm_car",
      route: `${origin.lat},${origin.lon};${destination.lat},${destination.lon}`,
    });
    mapLink.href = `https://www.openstreetmap.org/directions?${mapParameters}`;
    resultCard.hidden = false;
    setStatus("");
  } catch (error) {
    setStatus(
      error instanceof Error ? error.message : "경로 조회 중 오류가 발생했습니다.",
      true,
    );
  } finally {
    updateCalculateButton();
  }
}

for (const [key, entry] of Object.entries(places)) {
  entry.button.addEventListener("click", () => searchPlace(key));
  entry.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") searchPlace(key);
  });
  entry.input.addEventListener("input", () => {
    entry.requestId += 1;
    entry.selected = null;
    entry.selection.textContent = "장소를 검색해 선택해 주세요";
    entry.selection.classList.remove("is-selected");
    entry.suggestions.hidden = true;
    clearResult();
    setStatus("");
    updateCalculateButton();
  });
}

calculateButton.addEventListener("click", calculateDistance);
