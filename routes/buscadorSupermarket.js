const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();

app.use(cors());
app.use(express.json());

const {connection} = require("../config.db");

app.post('/buscadorSupermarket', async (req, res) => {
  const { lat, lng } = req.body;

  if (!lat || !lng) {
    return res.status(400).json({ error: 'Faltan las coordenadas lat y lng' });
  }

  const latNum = Number(lat);
  const lngNum = Number(lng);
  const RADIO_KM = 100;
  const LIMITE_COMERCIOS = 10;

  try {
    const deltaLat = RADIO_KM / 111;
    const deltaLng = RADIO_KM / (111 * Math.cos((latNum * Math.PI) / 180));

    
    const query = `
      SELECT 
        idsupermarkets,
        osm_id,
        supermarket_id,
        supermarket_name,
        supermarket_CP,
        supermarket_address,
        supermarket_city,
        lat,
        lng,
        supermarket_url,
        warehouse,
        (6371 * ACOS(
          LEAST(1.0, COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(lng) - RADIANS(?)) +
          SIN(RADIANS(?)) * SIN(RADIANS(lat)))
        )) AS distanciaKm
      FROM supermarkets
      WHERE lat BETWEEN ? AND ?
        AND lng BETWEEN ? AND ?
      HAVING distanciaKm <= ?
      ORDER BY distanciaKm ASC
      LIMIT 250
    `;

    const params = [
      latNum,
      lngNum,
      latNum,
      latNum - deltaLat,
      latNum + deltaLat,
      lngNum - deltaLng,
      lngNum + deltaLng,
      RADIO_KM
    ];

 const [rows] = await connection.promise().query(query, params);

    const combinacionVista = new Set();
    const resultadoFinal = [];

    for (const row of rows) {
      const nombreNormalizado = row.supermarket_name
        ? String(row.supermarket_name).trim().toLowerCase()
        : '';
      const cpNormalizado = row.supermarket_CP
        ? String(row.supermarket_CP).trim()
        : '';

      const claveUnica = `${nombreNormalizado}|${cpNormalizado}`;

      if (combinacionVista.has(claveUnica)) {
        continue;
      }

      combinacionVista.add(claveUnica);

      resultadoFinal.push({
        idsupermarkets: row.idsupermarkets,
        osm_id: row.osm_id,
        supermarket_id: row.supermarket_id,
        supermarket_name: row.supermarket_name,
        supermarket_CP: cpNormalizado || null,
        supermarket_address: row.supermarket_address,
        supermarket_city: row.supermarket_city,
        distanciaKm: Number(Number(row.distanciaKm).toFixed(2)),
        lat: Number(row.lat),
        lng: Number(row.lng),
        supermarket_url: row.supermarket_url,
        warehouse: row.warehouse
      });

      if (resultadoFinal.length >= LIMITE_COMERCIOS) {
        break;
      }
    }

    res.json(resultadoFinal);
  } catch (error) {
    console.error('Error consultando supermarkets:', error);
    res.status(500).json({ error: 'No se pudieron obtener los comercios en este momento.' });
  }
});

module.exports = app;
