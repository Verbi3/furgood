"""Make stub models with the CONTRACT shapes. Fixed seed. Not real models."""
import json, numpy as np, onnx
from onnx import helper as h, TensorProto as T, numpy_helper as nh
rng = np.random.default_rng(7)
# input -> mean over H,W -> [1,3]; features = tanh(pool@W1+b1) [1,576]; logits = pool@W2+b2 [1,1000]
# pool is normalised RGB. Stub logits: warm/brown images -> dog class 207, blue-ish -> non-pet class 971.
W1 = rng.normal(0, 1, (3, 576)).astype('f'); b1 = rng.normal(0, .1, 576).astype('f')
W2 = np.zeros((3, 1000), 'f'); b2 = np.full(1000, -3, 'f')
W2[:, 207] = [8, 0, -8]; W2[:, 281] = [6, 0, -6]; W2[:, 971] = [-8, 0, 8]; b2[207] = 2; b2[971] = 2
init = [nh.from_array(x, n) for x, n in [(W1,'W1'),(b1,'b1'),(W2,'W2'),(b2,'b2')]]
init.append(nh.from_array(np.array([2,3],'int64'), 'axes'))
nodes = [h.make_node('ReduceMean', ['input'], ['pool'], axes=[2,3], keepdims=0),
 h.make_node('MatMul', ['pool','W1'], ['f0']), h.make_node('Add', ['f0','b1'], ['f1']),
 h.make_node('Tanh', ['f1'], ['features']),
 h.make_node('MatMul', ['pool','W2'], ['l0']), h.make_node('Add', ['l0','b2'], ['logits'])]
g = h.make_graph(nodes, 'stub', [h.make_tensor_value_info('input', T.FLOAT, [1,3,224,224])],
  [h.make_tensor_value_info('features', T.FLOAT, [1,576]), h.make_tensor_value_info('logits', T.FLOAT, [1,1000])], init)
m = h.make_model(g, opset_imports=[h.make_opsetid('', 17)]); m.ir_version = 8
onnx.checker.check_model(m); onnx.save(m, 'stubs/backbone.onnx')
w = (rng.normal(0, 1, 576) * .05).tolist()
json.dump({"weights": w, "bias": 0.0, "bands": {"low_max": -0.3, "high_min": 0.3},
 "cv": {"rmse": 17.9, "baseline_rmse": 20.6, "r2": 0.06, "spearman": 0.25}, "stub": True}, open('stubs/photo_head.json','w'))
names = ["age_months","type","health","vaccinated","sterilized","fee","photo_amt","desc_len","quantity"]
mean = [10,1.5,1.1,1.7,1.8,30,3.9,250,1.6]; std = [18,.5,.3,.7,.7,80,3.5,200,1.5]
coef = [-.25,-.1,-.05,.1,.1,-.1,.15,.1,-.2]
json.dump({"features":[{"name":n,"mean":a,"std":b,"coef":c} for n,a,b,c in zip(names,mean,std,coef)],
 "intercept": -0.2, "target": "AdoptionSpeed<=2", "cv": {"auc":0.62,"baseline_auc":0.5,"brier":0.24}, "stub": True}, open('stubs/case_ranker.json','w'))
json.dump({"stub": True, "pet_threshold": 0.5, "photo": {"cv_rmse":17.9,"baseline_rmse":20.6,"r2":0.06,"spearman":0.25},
 "ranker": {"auc":0.62,"baseline_auc":0.5,"brier":0.24}, "model_size_mb": 0.01, "note": "stub numbers, replaced by real metrics.json"}, open('stubs/metrics.json','w'), indent=1)
