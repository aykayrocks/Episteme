"""Names that Episteme looks for in every topic: methods, datasets and places.

No list can hold every method of every field. So trends_count.py also learns names from the papers
themselves. This list is there for two reasons: it puts different names for one thing together, and
it knows methods whose name does not sound like one, such as LASSO.

Each line is one thing. The first name is the one we show, and the others mean the same.
"""

METHODS = """
machine learning
deep learning
random forest
decision tree
support vector machine | support vector regression | SVM | SVR
logistic regression
linear regression | multiple regression | ordinary least squares
LASSO | ridge regression | elastic net
gradient boosting | XGBoost | LightGBM | CatBoost | gradient boosted trees | extreme gradient boosting
naive Bayes
k-nearest neighbors | k-nearest neighbour | k-nearest neighbours | KNN
k-means clustering | k-means
hierarchical clustering
principal component analysis | PCA
neural network | artificial neural network | multilayer perceptron | ANN | MLP
convolutional neural network | CNN
recurrent neural network | RNN
LSTM | long short-term memory
GRU | gated recurrent unit
transformer models | vision transformer | transformer model | transformer-based | BERT
large language models | large language model | LLM | ChatGPT | GPT-4
graph neural network | graph convolutional network | GNN | GCN
generative adversarial network | GAN
diffusion model
autoencoder | variational autoencoder
attention mechanism | self-attention
transfer learning
reinforcement learning
federated learning
ensemble learning | ensemble model | ensemble method
explainable AI | SHAP | explainable artificial intelligence | XAI | LIME explanation
Gaussian process | kriging
Bayesian model | Bayesian inference | Bayesian network | Bayesian analysis
hidden Markov model
Markov chain Monte Carlo | MCMC
Monte Carlo simulation | Monte Carlo
genetic algorithm | evolutionary algorithm
particle swarm optimization
fuzzy logic
ARIMA | autoregressive integrated moving average | SARIMA
time series analysis
natural language processing | NLP
topic modeling | latent Dirichlet allocation | LDA topic
sentiment analysis
computer vision
quantum computing | quantum annealing | quantum algorithm
analysis of variance | ANOVA | MANOVA | ANCOVA
t-test
correlation analysis | Pearson correlation | Spearman correlation
chi-square test | chi-squared test
factor analysis | exploratory factor analysis | confirmatory factor analysis
structural equation modeling | structural equation model | path analysis | PLS-SEM
mediation analysis
multilevel model | mixed-effects model | mixed effects model | hierarchical linear model
latent profile analysis | latent class analysis
survival analysis | Cox regression | Cox proportional hazards | Kaplan-Meier
propensity score matching | propensity score
difference-in-differences | difference in difference
instrumental variable
regression discontinuity
panel data analysis | fixed effects model | panel data
input-output analysis
network analysis | social network analysis
spatial analysis | geographic information system | geographically weighted regression
remote sensing | satellite data | satellite imagery | satellite image
systematic review | scoping review | umbrella review
meta-analysis
bibliometric analysis | bibliometric
randomized controlled trial | randomised controlled trial | RCT | randomized trial | randomized clinical trial
cohort study | prospective cohort | retrospective cohort
case-control study
cross-sectional study | cross-sectional survey | cross-sectional design | cross-sectional
longitudinal study | longitudinal survey | longitudinal data | longitudinal design
quasi-experimental design | quasi-experiment | quasi-experimental
case study
double-blind trial | double-blind
interviews | semi-structured interview | in-depth interview | interview
focus groups | focus group
questionnaire | online survey | self-report questionnaire
thematic analysis
content analysis
discourse analysis
grounded theory
ethnography | ethnographic | participant observation
phenomenological study | phenomenological approach | phenomenological research | hermeneutic phenomenology
mixed methods | mixed method
action research
Delphi method | Delphi study | Delphi technique
archival research | archival source | archival record | archival document
excavation | archaeological excavation
radiocarbon dating | radiocarbon
isotope analysis | stable isotope | isotopic analysis
ancient DNA
fMRI | functional magnetic resonance imaging | functional MRI
MRI | magnetic resonance imaging
EEG | electroencephalography | electroencephalogram
MEG | magnetoencephalography
transcranial stimulation | transcranial magnetic stimulation | transcranial direct current stimulation
eye tracking
polysomnography
actigraphy
optogenetics | optogenetic
computed tomography
ultrasound imaging | ultrasonography
animal model | mouse model | rat model
cell culture
PCR | polymerase chain reaction | qPCR | RT-PCR
RNA sequencing | RNA-seq | transcriptomics | transcriptome analysis
single-cell sequencing | single-cell RNA sequencing | scRNA-seq
whole-genome sequencing | next-generation sequencing
genome-wide association study | GWAS | genome-wide association
CRISPR | CRISPR/Cas9 | CRISPR-Cas9 | CRISPR-Cas
base editing
prime editing
RNA interference | RNAi
Agrobacterium transformation | Agrobacterium-mediated transformation | Agrobacterium-mediated
western blot | western blotting
ELISA | enzyme-linked immunosorbent assay
flow cytometry
immunohistochemistry
mass spectrometry | LC-MS | GC-MS | proteomics
chromatography | HPLC | gas chromatography | liquid chromatography
NMR spectroscopy | nuclear magnetic resonance | NMR
Raman spectroscopy
infrared spectroscopy | FTIR
fluorescence microscopy | confocal microscopy | fluorescence imaging
scanning electron microscopy
transmission electron microscopy
atomic force microscopy
cryo-electron microscopy | cryo-EM
X-ray diffraction | XRD
X-ray crystallography
X-ray photoelectron spectroscopy | XPS
photoluminescence
spin coating | spin-coating
density functional theory | first-principles calculation | DFT
molecular dynamics | molecular dynamics simulation
molecular docking
finite element method | finite element analysis | finite element model
computational fluid dynamics | CFD
circular dichroism
optical tweezers | force spectroscopy
AlphaFold | AlphaFold2 | AlphaFold3
life cycle assessment
cost-effectiveness analysis | cost-benefit analysis
agent-based model | agent-based modeling | agent-based simulation
system dynamics
chemical transport model | WRF-Chem | CMAQ
"""

DATASETS = """
ImageNet
CIFAR-10 | CIFAR-100 | CIFAR
MNIST
COCO dataset | MS COCO | Microsoft COCO
KITTI
Cityscapes
LibriSpeech
SQuAD
WordNet
Wikipedia
Common Crawl
MIMIC | MIMIC-III | MIMIC-IV | MIMIC-CXR
UK Biobank
NHANES | National Health and Nutrition Examination Survey
Framingham Heart Study
Global Burden of Disease
SEER | SEER database
ADNI | Alzheimer's Disease Neuroimaging Initiative
Human Connectome Project
The Cancer Genome Atlas | TCGA
Gene Expression Omnibus
Protein Data Bank | PDB
UniProt | Swiss-Prot
CASP competition | CASP13 | CASP14 | CASP15 | CASP16
AlphaFold Protein Structure Database | AlphaFold database
GenBank
1000 Genomes Project | 1000 Genomes
Demographic and Health Surveys | Demographic and Health Survey
World Values Survey
European Social Survey
General Social Survey
World Bank data | World Development Indicators
PISA survey | Programme for International Student Assessment
TIMSS
TALIS
Health and Retirement Study
China Family Panel Studies
CHARLS | China Health and Retirement Longitudinal Study
Sentinel-2
Sentinel-5P | TROPOMI
MODIS
Landsat
ERA5
CMIP6
Reddit
Twitter | tweets
Kaggle
UCI Machine Learning Repository | UCI repository
OpenStreetMap
"""

# Reviews search for papers in these. They are not the data of a study.
LIBRARIES = """
Scopus; Web of Science; PubMed; MEDLINE; Google Scholar; PsycInfo; Embase; CINAHL; ERIC;
Cochrane Library; Cochrane; IEEE Xplore; ScienceDirect; JSTOR; EBSCO; ProQuest; Dimensions
"""

# Small words say nothing about whether a name is about the topic.
SMALL_WORDS = """
a an and are as at by for from in into is of on or the their to with among between
"""

# Words that begin a sentence or a title, and are not part of the name of a dataset.
NOT_A_NAME = """
a an the this these our we using in on for from with and of its both two three new novel
public available large real world open source benchmark data dataset training test results
experimental experiments extensive evaluation based deep machine learning additionally
furthermore moreover finally ai ml online electronic search national international global
creating introducing building towards toward methods method background original standard
english chinese medical image images multi custom small big main full several
"""

# A keyword that ends like this is nearly always a method, a tool or a design, in any field.
METHOD_ENDINGS = """
regression; algorithm; neural network; classifier; clustering; simulation; modeling; microscopy;
spectroscopy; spectrometry; chromatography; sequencing; tomography; electrophoresis;
crystallography; diffraction; assay; cytometry; interview; questionnaire; inventory; scale;
sleep quality index; trial; case study; paradigm; task; imaging; meta analysis; factor analysis;
path analysis; content analysis; discourse analysis; regression analysis; cluster analysis;
network analysis; spectral analysis; phylogenetic analysis; annealing; decomposition;
interpolation; cross validation; optimization; feature selection; calorimetry; voltammetry;
polymerase chain reaction; annotation; framework analysis; deposition; coating; learning model;
state model; forecasting model; coarse grained model
"""

# These end like a method, but name a thing that is studied.
NOT_METHODS = """
clinical trial; body image; large scale; small scale; multitasking; memory task; cognitive task;
crop yield optimization; time scale; working memory task; field trial; learning paradigm; regression analysis;
regression model; statistical model; machine learning model; performance task
"""

# Words too general to say anything about a topic.
NOT_THEMES = """
review; study; research; model; analysis; data; method; theory; application; prediction; time;
system; performance; effect; result; factor; literature review; comparative analysis; accuracy;
evaluation; development; technology; challenge; future direction; future perspective; concentration;
statistical analysis; data analysis; participant; article; technique; approach; design; quality;
prediction accuracy; model comparison; performance evaluation; parameter; experiment; learning;
high quality; sample size; mechanism; history; practice; knowledge; program; education; impact;
plant; adult; age; gender; intervention; treatment; perception; risk factor; mediation; strategy;
regression model; regression analysis; statistical model; machine learning model
"""

# Continent, country, then its cities or the words that people use for it.
PLACES = """
Africa: Algeria; Angola; Benin; Botswana; Burkina Faso; Burundi; Cameroon; DR Congo | Congo; Egypt | Egyptian | Cairo; Ethiopia | Ethiopian | Addis Ababa; Ghana | Ghanaian | Accra; Ivory Coast | Côte d'Ivoire; Kenya | Kenyan | Nairobi; Libya; Madagascar; Malawi; Mali; Mauritius; Morocco | Moroccan; Mozambique; Namibia; Niger; Nigeria | Nigerian | Lagos; Rwanda; Senegal | Dakar; Sierra Leone; Somalia; South Africa | South African | Johannesburg | Cape Town; Sudan; Tanzania; Tunisia | Tunisian; Uganda | Ugandan | Kampala; Zambia; Zimbabwe
Asia: Afghanistan; Armenia; Azerbaijan; Bangladesh | Bangladeshi | Dhaka; Bahrain; Bhutan; Cambodia; China | Chinese | Beijing | Shanghai | Wuhan | Guangzhou | Shenzhen | Chengdu | Xi'an | Tianjin | Hangzhou; Hong Kong; India | Indian | Delhi | Mumbai | Bengaluru | Bangalore | Chennai | Hyderabad | Kolkata; Indonesia | Indonesian | Jakarta; Iran | Iranian | Tehran; Iraq | Iraqi | Baghdad; Israel | Israeli; Japan | Japanese | Tokyo; Kazakhstan; Kuwait; Kyrgyzstan; Laos; Lebanon | Lebanese; Malaysia | Malaysian | Kuala Lumpur; Mongolia | Ulaanbaatar; Myanmar; Nepal | Nepalese | Kathmandu; Oman; Pakistan | Pakistani | Lahore | Karachi; Palestine | Palestinian; Philippines | Filipino | Manila; Qatar; Saudi Arabia | Saudi | Riyadh; Singapore; South Korea | Korean | Seoul; Sri Lanka | Colombo; Syria; Taiwan | Taiwanese | Taipei; Tajikistan; Thailand | Thai | Bangkok; Türkiye | Turkish | Istanbul | Ankara; United Arab Emirates | Dubai; Uzbekistan; Vietnam | Vietnamese | Hanoi | Ho Chi Minh City; Yemen
Europe: Albania; Austria | Austrian | Vienna; Belarus; Belgium | Belgian; Bosnia; Bulgaria | Bulgarian | Sofia; Croatia | Croatian; Cyprus; Czechia | Czech Republic | Prague; Denmark | Danish | Copenhagen; Estonia; Finland | Finnish | Helsinki; France | Paris; Germany | Berlin; Greece | Greek | Athens; Hungary | Hungarian | Budapest; Iceland; Ireland | Dublin; Italy | Italian | Milan | Rome; Kosovo; Latvia; Lithuania; Luxembourg; Malta; Moldova; Montenegro; Netherlands | Amsterdam; North Macedonia; Norway | Norwegian | Oslo; Poland | Polish | Warsaw | Krakow; Portugal | Lisbon; Romania | Romanian | Bucharest; Russia | Russian Federation | Moscow; Serbia | Serbian | Belgrade; Slovakia; Slovenia; Spain | Madrid | Barcelona; Sweden | Swedish | Stockholm; Switzerland | Swiss; Ukraine | Ukrainian | Kyiv; United Kingdom | UK | England | Scotland | Wales | London | Britain
North America: Canada | Canadian | Toronto | Ontario | British Columbia; Costa Rica; Cuba; Dominican Republic; El Salvador; Guatemala; Haiti; Honduras; Jamaica; Mexico | Mexican | Mexico City; Nicaragua; Panama; Trinidad and Tobago; United States | USA | U.S. | US | California | Los Angeles | New York City | Texas | Florida
South America: Argentina | Argentine | Buenos Aires; Bolivia; Brazil | Brazilian | São Paulo | Rio de Janeiro; Chile | Chilean | Santiago; Colombia | Colombian | Bogotá | Medellín; Ecuador | Ecuadorian | Quito; Guyana; Paraguay; Peru | Peruvian | Lima; Uruguay; Venezuela
Oceania: Australia | Australian | Sydney | Melbourne; Fiji; New Zealand; Papua New Guinea
"""
