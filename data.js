// Authentic KMRL Pavan Doot Feeder Network data
const KMRL_ROUTES = [
  {
    route_id: "KMRL-F01",
    name: "Aluva - CIAL Airport",
    source: "Aluva Metro Station",
    destination: "Cochin International Airport",
    buses: 2,
    nominal: 26,
    color: "#0284c7",
    waypoints: [
      [10.1098, 76.3498, "Aluva Metro Hub"],
      [10.1215, 76.3572, "Pulinchodu / Paravur Jn"],
      [10.1340, 76.3712, "Athani Junction"],
      [10.1485, 76.3880, "Nayathode"],
      [10.1556, 76.3980, "CIAL Terminal T1"],
      [10.1585, 76.4025, "CIAL Terminal T3"],
    ],
  },
  {
    route_id: "KMRL-F02",
    name: "Kaloor - Kakkanad Infopark",
    source: "Kaloor JLN Stadium Metro",
    destination: "Infopark Phase 1 & 2",
    buses: 3,
    nominal: 28,
    color: "#d97706",
    waypoints: [
      [9.9982, 76.2999, "JLN Stadium Kaloor Metro"],
      [10.0035, 76.3075, "Palarivattom Junction"],
      [10.0125, 76.3260, "Vazhakkala Substation"],
      [10.0198, 76.3452, "Padamugal Signal"],
      [10.0150, 76.3590, "Kakkanad Civil Station"],
      [10.0112, 76.3665, "Infopark Phase 1"],
      [10.0078, 76.3740, "Infopark Phase 2 / SmartCity"],
    ],
  },
  {
    route_id: "KMRL-F03",
    name: "Edapally - Amrita Hospital",
    source: "Edapally Metro (Lulu Mall)",
    destination: "Amrita Hospital & Campus",
    buses: 2,
    nominal: 22,
    color: "#7c3aed",
    waypoints: [
      [10.0261, 76.3082, "Edapally Metro (Lulu)"],
      [10.0350, 76.3015, "Edapally Toll Gate"],
      [10.0435, 76.2950, "Cheranalloor Signal"],
      [10.0520, 76.2905, "Amrita Hospital OP Hub"],
      [10.0550, 76.2870, "Amrita Campus"],
    ],
  },
  {
    route_id: "KMRL-F04",
    name: "MG Road - High Court",
    source: "Maharajas College Metro",
    destination: "High Court / Water Metro",
    buses: 2,
    nominal: 20,
    color: "#0d9488",
    waypoints: [
      [9.9723, 76.2842, "Maharajas College Metro"],
      [9.9785, 76.2810, "MG Road Shenoys"],
      [9.9860, 76.2775, "Menaka Arcade"],
      [9.9890, 76.2745, "Marine Drive"],
      [9.9925, 76.2720, "High Court / Water Metro"],
    ],
  },
  {
    route_id: "KMRL-F05",
    name: "Vyttila - Kakkanad Collectorate",
    source: "Vyttila Mobility Hub Metro",
    destination: "Kakkanad Collectorate & SmartCity",
    buses: 2,
    nominal: 25,
    color: "#be185d",
    waypoints: [
      [9.9678, 76.3218, "Vyttila Mobility Hub"],
      [9.9790, 76.3280, "Thykoodam / Eroor Rd"],
      [9.9950, 76.3390, "Tripunithura Bypass Jn"],
      [10.0090, 76.3480, "Chittethukara"],
      [10.0160, 76.3570, "Kakkanad Collectorate"],
      [10.0120, 76.3680, "SmartCity Pavilion"],
    ],
  },
  {
    route_id: "KMRL-F06",
    name: "Thripunithura - Hill Palace",
    source: "Thripunithura Terminal Metro",
    destination: "Hill Palace & Chottanikkara",
    buses: 1,
    nominal: 19,
    color: "#1d4ed8",
    waypoints: [
      [9.9482, 76.3512, "Thripunithura Metro"],
      [9.9520, 76.3580, "Statue Junction"],
      [9.9540, 76.3645, "Hill Palace Complex"],
      [9.9450, 76.3810, "Thiruvankulam Jn"],
      [9.9320, 76.3920, "Chottanikkara South Gate"],
    ],
  },
];

// Kochi Metro Blue Line stations (spine for the Transit Map)
const BLUE_LINE = [
  [10.1098, 76.3498, "Aluva"],
  [10.0261, 76.3082, "Edapally"],
  [9.9982, 76.2999, "Kaloor"],
  [9.9723, 76.2842, "Maharajas"],
  [9.9678, 76.3218, "Vyttila"],
  [9.9482, 76.3512, "Thripunithura"],
];

// 12 Electric Pavan Doot Buses (32 seated + 18 standing = 50 max each)
const FLEET_BUSES = [
  { id: "KL-07-KMRL-101", route: "KMRL-F01", driver: "Manoj K." },
  { id: "KL-07-KMRL-102", route: "KMRL-F01", driver: "Sujith P." },
  { id: "KL-07-KMRL-201", route: "KMRL-F02", driver: "Arun Kumar" },
  { id: "KL-07-KMRL-202", route: "KMRL-F02", driver: "Biju Varghese" },
  { id: "KL-07-KMRL-203", route: "KMRL-F02", driver: "Deepak Raj" },
  { id: "KL-07-KMRL-301", route: "KMRL-F03", driver: "Faisal M." },
  { id: "KL-07-KMRL-302", route: "KMRL-F03", driver: "Govind S." },
  { id: "KL-07-KMRL-401", route: "KMRL-F04", driver: "Harikrishnan" },
  { id: "KL-07-KMRL-402", route: "KMRL-F04", driver: "Ibrahim Kutty" },
  { id: "KL-07-KMRL-501", route: "KMRL-F05", driver: "Jayaprakash" },
  { id: "KL-07-KMRL-502", route: "KMRL-F05", driver: "Kishore N." },
  { id: "KL-07-KMRL-601", route: "KMRL-F06", driver: "Lijo Thomas" },
];

// Kerala fixed public holidays & festivals (month-day)
const KERALA_HOLIDAYS = {
  "1-1": "New Year's Day",
  "1-26": "Republic Day",
  "4-14": "Vishu Festival",
  "5-1": "May Day",
  "8-15": "Independence Day",
  "8-28": "First Onam",
  "8-29": "Thiruvonam",
  "8-30": "Third Onam",
  "10-2": "Gandhi Jayanti",
  "11-1": "Kerala Piravi",
  "12-25": "Christmas Day",
};

// Trained Gradient Boosting model evaluation summary (2,000 train / 500 test trips)
const MODEL_META = {
  model_name: "Gradient Boosting Classifier",
  train_rows: 2000,
  test_rows: 500,
  metrics: {
    cv_macro_f1: 88.15,
    test_accuracy: 86.6,
    test_macro_f1: 86.55,
    surge_recall: 85.56,
    roc_auc: 0.95,
  },
  confusion_matrix: { tn: 202, fp: 28, fn: 39, tp: 231 },
  surge_threshold: 70.0,
};