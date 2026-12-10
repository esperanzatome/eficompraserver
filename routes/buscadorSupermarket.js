const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());


const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];


const cache = new Map();
const CACHE_TTL_MS = 60 * 60 * 1000;

function calcularDistanciaKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}


async function consultarOverpassSeguro(query) {
  for (const url of OVERPASS_MIRRORS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000); 

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Eficompra'
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        return data.elements || [];
      }
    } catch (err) {
      
      continue;
    }
  }
  throw new Error('Todos los servidores de Overpass están ocupados.');
}

app.post('/buscadorSupermarket', async (req, res) => {
  const { lat, lng } = req.body;

  if (!lat || !lng) {
    return res.status(400).json({ error: 'Faltan las coordenadas lat y lng' });
  }


  const cacheKey = `${Number(lat).toFixed(2)}_${Number(lng).toFixed(2)}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return res.json(cached.data);
  }

  const LIMITE_COMERCIOS = 10;
  const tiposBarrio = 'supermarket|convenience|bakery|greengrocer|butcher|seafood|deli|dairy|organic|food';

 
  const anillos = [
    { radio: 1500, filtro: `"shop"~"${tiposBarrio}"`, incluirMercados: true },
    { radio: 10000, filtro: `"shop"~"${tiposBarrio}"`, incluirMercados: true },
    { radio: 35000, filtro: `"shop"~"supermarket|convenience"`, incluirMercados: false },
    { radio: 100000, filtro: `"shop"="supermarket"`, incluirMercados: false }
  ];

  const unicosMap = new Map();

  try {
    for (const anillo of anillos) {
      const query = `
        [out:json][timeout:15];
        (
          node[${anillo.filtro}](around:${anillo.radio},${lat},${lng});
          way[${anillo.filtro}](around:${anillo.radio},${lat},${lng});
          ${anillo.incluirMercados ? `node["amenity"="marketplace"](around:${anillo.radio},${lat},${lng});` : ''}
        );
        out center;
      `;

      const elementos = await consultarOverpassSeguro(query);

      for (const item of elementos) {
        const tags = item.tags || {};
        const nombreBruto = tags.brand || tags.name;
        const itemLat = item.lat || item.center?.lat;
        const itemLng = item.lon || item.center?.lon;

        if (!nombreBruto || !itemLat || !itemLng) continue;

        const distancia = calcularDistanciaKm(lat, lng, itemLat, itemLng);
  
        if (distancia > 100) continue;

        const clave = nombreBruto.trim().toLowerCase();

  
        if (!unicosMap.has(clave) || distancia < unicosMap.get(clave).distanciaKm) {
          unicosMap.set(clave, {
            nombre: nombreBruto.trim(),
            tipo: tags.shop || tags.amenity,
            distanciaKm: Number(distancia.toFixed(2)),
            direccion: [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ') || 'Dirección no disponible',
            lat: itemLat,
            lng: itemLng
          });
        }
      }

     
      if (unicosMap.size >= LIMITE_COMERCIOS) {
        break;
      }
    }

  
    const resultadoFinal = Array.from(unicosMap.values())
      .sort((a, b) => a.distanciaKm - b.distanciaKm)
      .slice(0, LIMITE_COMERCIOS);

    cache.set(cacheKey, { timestamp: Date.now(), data: resultadoFinal });

    res.json(resultadoFinal);
  } catch (error) {
    console.error(error);
    res.status(503).json({ error: 'No se pudieron obtener los comercios en este momento.' });
  }
});

module.exports = app;