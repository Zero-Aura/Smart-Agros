
# Smart Agriculture Assistant for Nepal
### Team: Upendra Sumit Suprit Emon

A location-aware web application built to help farmers, agronomists, and agricultural planners across Nepal's diverse ecological zones (Terai, Hills, and Mountains) make data-backed planting and watering decisions. By combining interactive map selection, live weather and rainfall forecasts, and local soil data, the platform recommends suitable crops and practical irrigation schedules.
# Core Website Features

1. **Smart Crop Recommendation:**— Suggests high-yield crops suited to the selected location's soil profile, season, and local climate.
2. **Smart Irrigation Recommendation:** — Calculates watering guidance based on crop needs, soil conditions, and upcoming rainfall.
3. **Location-Based Soil Analysis:** — Retrieves key soil properties (such as pH, organic matter, nitrogen, phosphorus, potassium, and texture) from map coordinates.
4. **Crop Suitability Checker:** — Evaluates how well a chosen crop matches the selected plot's soil and weather conditions.
5. **Alternative Crop Suggestions:** — Offers backup crop options when a preferred crop faces poor soil fit or weather risk.
6. **Detailed Soil Health Report:** — Generates a clear summary of soil strengths, nutrient gaps, and practical soil care steps.
7. **Live Weather and Rainfall Forecast:** — Displays current conditions alongside short-term temperature, humidity, and rainfall forecasts.

# Problem Solved

1. **Guesswork in crop selection:** Nepal's climate and soil change sharply across short distances between the Terai, Hills, and Mountains. Relying on broad regional advice often leads to poor crop fit and lower yields.
2. **Over-watering and under-watering:** Without combining crop water needs, soil conditions, and upcoming rainfall, farmers risk wasting scarce water or stressing crops during dry spells.
3. **Limited access to local soil insights:** Lab soil testing can be slow or hard to reach in rural areas, leaving growers without quick visibility into pH, organic matter, and nutrient levels for a specific plot.
4. **Scattered weather and farm planning data:** Rainfall forecasts, soil data, and planting guidance usually live in separate tools, making day-to-day field decisions slow and hard to compare.
5. **High risk when conditions shift:** When a planned crop does not match a plot's soil or faces unfavorable weather, growers need fast suitability checks and practical backup crops before investing in seeds and fertilizer.
# Limitations

1. **Satellite and grid estimates vs. lab tests:** Coordinate-based soil values approximate conditions over a grid cell and can miss plot-level variation from recent compost, lime, or fertilizer use. Confirm major input investments with a local soil lab when available.
2. **Microclimate differences:** Steep valleys and ridges in Nepal's Hills and Mountains can experience local rain and temperature swings that coarse weather grids smooth out.
3. **Offline and API fallback:** When external weather or soil endpoints time out during demos or low-connectivity use, the app serves labeled regional sample records so the workflow remains testable.
# Quick links
[Live Demo](https://github.com/Zero-Aura/Smart-Agros.git)
