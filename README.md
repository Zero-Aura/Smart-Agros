
# Smart Agriculture Assistant for Nepal
### Team: Upendra, Sumit, Suprit, Emon

A location-aware web application built to help farmers, agronomists, and agricultural planners across Nepal's diverse ecological zones (Terai, Hills, and Mountains) make data-backed planting and watering decisions. By combining interactive map selection, live weather and rainfall forecasts, and local soil data, the platform recommends suitable crops and practical irrigation schedules.
# Why Nepal?
Nepal's agricultural landscape is characterized by significant geographic and climatic diversity.
Growing conditions can vary substantially between the Terai, Hills, and Mountains, making uniform agricultural recommendations less effective.

The Smart Agriculture Assistant addresses this challenge by providing location-aware insights rather than relying exclusively on broad regional assumptions.

1. **Terai Region**
Generally warmer growing conditions
Extensive lowland agricultural areas
Diverse seasonal cropping opportunities
2. **Hill Region**
Variable elevations and microclimates
Terraced agricultural landscapes
Diverse soil and irrigation conditions
3. **Mountain Region**
Cooler growing conditions
Shorter growing seasons in many locations
Greater climate and terrain constraints

By accounting for geographic differences, the application helps users make more informed agricultural decisions.
# Objectives
The primary objective of the Smart Agriculture Assistant is to simplify agricultural decision-making through a single, easy-to-use platform.

The application aims to:

1. **Recommend crops** based on local soil and climate conditions.
2. **Optimize irrigation** using crop water requirements and rainfall forecasts.
3. Provide **location-specific soil health insights.**
4. Deliver **weather information** for better farming decisions.
5. Evaluate **crop suitability** before planting.
6. Suggest **alternative crops** when conditions are unfavorable.
7. Support **sustainable and resource-efficient** farming practices.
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
# Expected Impact

The Smart Agriculture Assistant aims to improve agricultural decision-making in Nepal by providing farmers with accessible, location-specific, and data-driven recommendations.

By integrating soil analysis, weather forecasts, crop recommendations, and irrigation guidance into a single platform, the application is expected to deliver the following benefits:

| Area | Expected Benefit |
|---|---|
|  Crop Planning | Helps farmers select suitable crops based on soil characteristics, climate, and seasonal conditions. |
|  Water Management | Promotes efficient irrigation by considering crop water requirements and upcoming rainfall. |
|  Soil Management | Improves awareness of soil health, nutrient availability, and potential soil improvement needs. |
|  Climate Awareness | Helps farmers make informed decisions using real-time weather information and rainfall forecasts. |
|  Farm Economics | May reduce unnecessary spending on seeds, fertilizers, and irrigation through better planning. |
|  Sustainability | Encourages responsible water usage, soil conservation, and sustainable farming practices. |
| Accessibility | Makes agricultural insights more accessible through a centralized, user-friendly web application. |
|  Risk Reduction | Helps farmers identify unsuitable crops and explore alternative planting options before investing resources. |
|  Decision-Making | Reduces reliance on guesswork by combining soil, climate, and crop suitability information. |

###  Long-Term Vision

Our vision is to support Nepal's agricultural community by transforming complex environmental data into practical farming recommendations.

The platform aims to contribute to:

- Improved agricultural productivity through informed crop selection.
- Reduced water wastage through weather-aware irrigation planning.
- Better soil health awareness and responsible nutrient management.
- Increased resilience to changing weather and environmental conditions.
- Greater accessibility to digital agricultural decision-support tools.
- More sustainable and resource-efficient agricultural practices across Nepal.

> **Note:** These are anticipated benefits of the platform. Actual outcomes will depend on data accuracy, local farming conditions, user adoption, and real-world validation.
# Limitations

1. **Satellite and grid estimates vs. lab tests:** Coordinate-based soil values approximate conditions over a grid cell and can miss plot-level variation from recent compost, lime, or fertilizer use. Confirm major input investments with a local soil lab when available.
2. **Microclimate differences:** Steep valleys and ridges in Nepal's Hills and Mountains can experience local rain and temperature swings that coarse weather grids smooth out.
3. **Offline and API fallback:** When external weather or soil endpoints time out during demos or low-connectivity use, the app serves labeled regional sample records so the workflow remains testable.
## AI Refrences
github copilot, chatgpt, claude

## Data Refrences
NARC, Open-meteo, Department of Hydrology and Meteorology(DHM), ISRIC SoilGrids, MET Norway, NASA Power, FAO irrigation water-management guidance, FAO post-harvest handling guidance
# Quick links
[Live Demo](https://github.com/Zero-Aura/Smart-Agros.git)
