const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const coursesRoutes = require('./routes/courses');
const modulesRoutes = require('./routes/modules');
const lessonsRoutes = require('./routes/lessons');
const materialsRoutes = require('./routes/materials');
const suggestionsRoutes = require('./routes/suggestions');
const Metrics = require('./routes/metrics')
const ambassadorRoutes = require('./routes/ambassadorRoutes');
const ambassadorAdminRoutes = require('./routes/ambassadorAdminRoutes');
dotenv.config();

//console.log('GOOGLE_APP_PASSWORD loaded:', process.env.GOOGLE_APP_PASSWORD ? 'Yes' : 'No');

const app = express();
const port = process.env.PORT ;

// Middleware
app.use(cors());
app.use(express.json());


// Connect to MongoDB
mongoose.connect(process.env.MONGO_URI).then(async () => {
  console.log('Connected to MongoDB');
  try {
    const Ambassador = require('./models/Ambassador');
    for (const indexName of ['userId_1', 'firebaseUid_1']) {
      try {
        await Ambassador.collection.dropIndex(indexName);
      } catch (indexErr) {
        if (indexErr.code !== 27 && indexErr.codeName !== 'IndexNotFound') {
          console.warn(`Could not drop legacy ${indexName} index:`, indexErr.message);
        }
      }
    }
    await Ambassador.syncIndexes();
  } catch (err) {
    console.warn('Ambassador index sync skipped:', err.message);
  }
}).catch(err => {
  console.error('MongoDB connection error:', err);
});

// Routes
app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/courses', coursesRoutes);
app.use('/modules', modulesRoutes);
app.use('/lessons', lessonsRoutes);
app.use('/materials', materialsRoutes);
app.use('/suggestions', suggestionsRoutes);
app.use('/metrics', Metrics);
app.use('/api/ambassadors', ambassadorRoutes);
app.use('/api/admin', ambassadorAdminRoutes);

app.get('/', (req, res) => {
  res.send('Backend for Coded Mind - REGISTER -> APPROVE -> LOGIN flow');
});

app.listen(port, () => {
  console.log("URI loaded:", !!process.env.MONGO_URI);
  console.log(`Server is running on port ${port}`);
});
