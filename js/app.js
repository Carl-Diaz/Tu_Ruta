const $ = id => document.getElementById(id);
const ZONA = { sur: 10.86, oeste: -72.872, norte: 10.91, este: -72.825 };
const mapa = L.map('mapa').setView([10.886, -72.848], 15);

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '© OpenStreetMap'
}).addTo(mapa);

const capa = L.layerGroup().addTo(mapa);
let yo = null;
let paradas = [];
let linea = null;
let pendiente = null;
let guardadas = {};

const estado = texto => $('estado').textContent = texto;

try {
  guardadas = JSON.parse(localStorage.getItem('direcciones')) || {};
} catch (error) {
  guardadas = {};
}

function recordar(nombre, lat, lon) {
  guardadas[nombre.toLowerCase()] = [lat, lon];
  try {
    localStorage.setItem('direcciones', JSON.stringify(guardadas));
  } catch (error) {}
}

function leer(clave) {
  try {
    return JSON.parse(localStorage.getItem(clave)) || [];
  } catch (error) {
    return [];
  }
}

function guardar(clave, valor) {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch (error) {}
}

paradas = leer('pendientes');

function pintarHistorial() {
  $('historial').textContent = '';
  leer('historial').forEach(historial => {
    const li = document.createElement('li');
    li.textContent = `${historial.fecha}: ${historial.nombre}`;
    $('historial').append(li);
  });
}

$('borrar').onclick = () => {
  if ($('borrar').textContent === 'Borrar historial') {
    return $('borrar').textContent = 'Toca otra vez para borrar';
  }

  guardar('historial', []);
  $('borrar').textContent = 'Borrar historial';
  pintarHistorial();
};

function pintar() {
  guardar('pendientes', paradas);
  capa.clearLayers();
  $('lista').textContent = '';

  if (yo) {
    L.circleMarker([yo.lat, yo.lon], { radius: 9 })
      .bindTooltip('Tú')
      .addTo(capa);
  }

  paradas.forEach((parada, indice) => {
    const li = document.createElement('li');
    const quitar = document.createElement('button');
    quitar.textContent = 'Quitar';
    quitar.onclick = () => {
      paradas.splice(indice, 1);
      cambiar();
    };

    const entregado = document.createElement('button');
    entregado.textContent = 'Entregado';
    entregado.onclick = () => {
      guardar('historial', [{
        nombre: parada.nombre,
        fecha: new Date().toLocaleString('es-CO')
      }, ...leer('historial')].slice(0, 200));
      paradas.splice(indice, 1);
      cambiar();
      pintarHistorial();
    };

    li.append(
      parada.nombre + (parada.tramo ? ` (${parada.tramo})` : ''),
      entregado,
      quitar
    );
    $('lista').append(li);

    L.marker([parada.lat, parada.lon], { draggable: true })
      .bindTooltip(`${indice + 1}. ${parada.nombre}`.replace(/</g, '&lt;'), {
        permanent: true
      })
      .on('dragend', event => {
        const coordenadas = event.target.getLatLng();
        parada.lat = coordenadas.lat;
        parada.lon = coordenadas.lng;
        recordar(parada.nombre, parada.lat, parada.lon);
        cambiar();
      })
      .addTo(capa);
  });
}

function cambiar() {
  if (linea) linea.remove();
  paradas.forEach(parada => delete parada.tramo);
  pintar();
}

function agregar(nombre, lat, lon) {
  if (paradas.length >= 18) {
    return estado('Máximo 18 direcciones por ruta.');
  }

  paradas.push({ nombre, lat, lon });
  cambiar();
  estado('Agregada: ' + nombre);
}

async function pedir(url) {
  const respuesta = await fetch(url);
  if (!respuesta.ok) {
    throw new Error('El servicio respondió ' + respuesta.status);
  }
  return respuesta.json();
}

async function buscarEsquina(tipo, via, cruce) {
  const patron = numero =>
    numero.replace(/[^0-9a-z]/gi, '').replace(/^(\d+)/, '$1 *');
  const otras = ['Calle', 'Diagonal'].includes(tipo)
    ? '(Carrera|Transversal)'
    : '(Calle|Diagonal)';
    const caja = `(${ZONA.sur},${ZONA.oeste},${ZONA.norte},${ZONA.este})`;
  const consulta =
    `[out:json][timeout:15];way[highway][name~"^${tipo} *${patron(via)}$",i]${caja}->.a;` +
    `way[highway][name~"^${otras} *${patron(cruce)}$",i]${caja}->.b;node(w.a)(w.b);out 1;`;

  const resultado = await pedir(
    'https://overpass-api.de/api/interpreter?data=' +
    encodeURIComponent(consulta)
  );
  return resultado.elements[0];
}

function limpiar() {
  ['via', 'cruce', 'placa', 'dir'].forEach(id => $(id).value = '');
}

$('agregar').onclick = async () => {
  const [tipo, via, cruce, placa, lugar] =
    ['tipo', 'via', 'cruce', 'placa', 'dir'].map(id => $(id).value.trim());

  if (!(via && cruce) && !lugar) {
    return estado('Escribe vía y cruce, o el nombre de un lugar.');
  }

  const direccion = via && cruce
    ? `${tipo} ${via} # ${cruce}${placa ? '-' + placa : ''}`
    : '';
  const nombre = [direccion, lugar].filter(Boolean).join(', ');
  const ya = guardadas[nombre.toLowerCase()];

  if (ya && ya[1] > ZONA.oeste) {
    agregar(nombre, ...ya);
    mapa.setView(ya, 17);
    return limpiar();
  }

  $('agregar').disabled = true;
  pendiente = null;
  estado('Buscando...');

  try {
    let resultado;

    if (direccion) {
      resultado = await buscarEsquina(tipo, via, cruce);
    } else {
      const parametros = new URLSearchParams({
        format: 'json',
        limit: 1,
        countrycodes: 'co',
        viewbox: `${ZONA.oeste},${ZONA.norte},${ZONA.este},${ZONA.sur}`,
        bounded: 1,
        q: lugar
      });
      [resultado] = await pedir(
        'https://nominatim.openstreetmap.org/search?' + parametros
      );
    }

    if (resultado) {
      agregar(nombre, +resultado.lat, +resultado.lon);
      mapa.setView([resultado.lat, resultado.lon], 17);

      if (direccion) {
        estado('Ubicada en la esquina. Arrastra el pin hasta la casa y quedará guardada.');
      }
      limpiar();
    } else {
      pendiente = nombre;
      estado(`No encontré "${nombre}". Toca la casa en el mapa y la recordaré.`);
    }
  } catch (error) {
    pendiente = nombre;
    estado('No se pudo buscar. Toca la casa en el mapa.');
  }

  setTimeout(() => $('agregar').disabled = false, 1100);
};

mapa.on('click', evento => {
  const nombre = pendiente ||
    $('dir').value.trim() ||
    'Punto ' + (paradas.length + 1);

  if (pendiente) {
    recordar(nombre, evento.latlng.lat, evento.latlng.lng);
  }

  agregar(nombre, evento.latlng.lat, evento.latlng.lng);
  pendiente = null;
  limpiar();
});

function ubicar() {
  estado('Obteniendo tu ubicación...');
  navigator.geolocation.getCurrentPosition(
    posicion => {
      yo = {
        lat: posicion.coords.latitude,
        lon: posicion.coords.longitude
      };
      cambiar();
      mapa.setView([yo.lat, yo.lon], 15);
      estado('Ubicación lista.');
    },
    () => estado('No pude ubicarte. Activa el permiso de ubicación y reintenta.'),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

$('miUbi').onclick = ubicar;

function mejorOrden(tabla) {
  const n = tabla.length - 1;
  const total = 1 << n;
  const costo = new Float64Array(total * n).fill(Infinity);
  const previo = new Int8Array(total * n);
  const valor = (origen, destino) => tabla[origen][destino] ?? Infinity;

  for (let j = 0; j < n; j++) {
    costo[(1 << j) * n + j] = valor(0, j + 1);
  }

  for (let mascara = 1; mascara < total; mascara++) {
    for (let j = 0; j < n; j++) {
      const actual = costo[mascara * n + j];
      if (actual === Infinity) continue;

      for (let k = 0; k < n; k++) {
        if (mascara & (1 << k)) continue;

        const indice = (mascara | (1 << k)) * n + k;
        const nuevoCosto = actual + valor(j + 1, k + 1);

        if (nuevoCosto < costo[indice]) {
          costo[indice] = nuevoCosto;
          previo[indice] = j;
        }
      }
    }
  }

  let mascara = total - 1;
  let j = 0;

  for (let k = 1; k < n; k++) {
    if (costo[mascara * n + k] < costo[mascara * n + j]) j = k;
  }

  if (costo[mascara * n + j] === Infinity) return [];

  const orden = [];
  while (mascara) {
    orden.unshift(j + 1);
    const anterior = previo[mascara * n + j];
    mascara ^= 1 << j;
    j = anterior;
  }

  return orden;
}

$('calcular').onclick = async () => {
  if (!yo) return estado('Primero necesito tu ubicación.');
  if (!paradas.length) return estado('Agrega al menos una dirección.');

  const coordenadas = puntos =>
    puntos.map(punto => `${punto.lon},${punto.lat}`).join(';');

  estado('Calculando...');
  $('calcular').disabled = true;

  try {
    const base = 'https://router.project-osrm.org';
    const tabla = await pedir(
      `${base}/table/v1/driving/${coordenadas([yo, ...paradas])}?annotations=duration,distance`
    );
    const orden = mejorOrden(tabla[$('criterio').value]);

    if (!orden.length) {
      throw new Error('no hay camino entre los puntos');
    }

    const nuevas = orden.map(indice => paradas[indice - 1]);
    const respuestaRuta = await pedir(
      `${base}/route/v1/driving/${coordenadas([yo, ...nuevas])}?overview=full&geometries=geojson`
    );
    const ruta = respuestaRuta.routes[0];

    cambiar();
    paradas = nuevas;

    ruta.legs.forEach((tramo, indice) => {
      paradas[indice].tramo =
        `${(tramo.distance / 1000).toFixed(1)} km, ` +
        `${Math.ceil(tramo.duration / 60)} min`;
    });

    pintar();
    linea = L.geoJSON(ruta.geometry).addTo(mapa);
    mapa.fitBounds(linea.getBounds(), { padding: [30, 30] });

    estado(
      `Ve primero a ${paradas[0].nombre}. ` +
      `Total: ${(ruta.distance / 1000).toFixed(1)} km, ` +
      `${Math.ceil(ruta.duration / 60)} min.`
    );
  } catch (error) {
    estado('No se pudo calcular: ' + error.message);
  }

  $('calcular').disabled = false;
};

pintar();
pintarHistorial();
ubicar();
