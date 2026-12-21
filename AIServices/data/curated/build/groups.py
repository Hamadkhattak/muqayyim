# alternatives that satisfy one requirement ("any one of")
G = {
 "frontend-developer":[["React","Angular","Vue.js"]],
 "backend-developer":[["Python","Java","Node.js","Go"],["PostgreSQL","MySQL","MongoDB"],["Apache Kafka","RabbitMQ"]],
 "full-stack-developer":[["React","Angular","Vue.js"],["Node.js","Python","Java"],["PostgreSQL","MySQL","MongoDB","SQL"],
   ["Amazon Web Services (AWS)","Microsoft Azure","Google Cloud"]],
 "android-developer":[["Kotlin","Java"]],
 "ios-developer":[["SwiftUI","UIKit"]],
 "cross-platform-mobile-developer":[["Flutter","React Native"],["Dart","JavaScript"],["Bloc","Provider","Riverpod"]],
 "devops-engineer":[["Jenkins","GitHub Actions","GitLab CI"],["Python","Bash"],["Amazon Web Services (AWS)","Microsoft Azure","Google Cloud"]],
 "cloud-engineer":[["Amazon Web Services (AWS)","Microsoft Azure","Google Cloud"],["Terraform","AWS CloudFormation"]],
 "site-reliability-engineer":[["Python","Go"]],
 "data-engineer":[["Google BigQuery","Amazon Redshift","Snowflake"],["Apache Spark","Databricks"],["PostgreSQL","MySQL"]],
 "data-analyst":[["Power BI","Tableau"],["Python","R"],["Matplotlib","Seaborn"]],
 "machine-learning-engineer":[["TensorFlow","PyTorch","Keras"]],
 "mlops-engineer":[["PyTorch","TensorFlow","scikit-learn"],["MLflow","Kubeflow"],["Jenkins","GitHub Actions"]],
 "ai-engineer":[["OpenAI API","Google Gemini API","Ollama","Hugging Face"],["LangChain","LlamaIndex"]],
 "ui-ux-designer":[["Figma","Adobe XD","Sketch"]],
 "product-manager":[["Agile","Scrum","Kanban"]],
 "game-developer":[["Unity","Unreal Engine","Godot"],["C#","C++"],["OpenGL","Vulkan","DirectX"]],
}

# Team decisions that override the evidence rule (2026-12-05): requirements kept OPTIONAL whatever their evidence.
# build.py and eval/curated_roles/add_onet_evidence.py both honour it (importance_note in the dataset).
OPTIONAL = {
 "cloud-engineer": {"Amazon EC2": "AWS-specific service; the role accepts AWS, Azure or Google Cloud",
                    "Amazon S3": "AWS-specific service; the role accepts AWS, Azure or Google Cloud"},
}
