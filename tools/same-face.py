# SFace (OpenCV Zoo, Apache-2.0) as a Core ML model: the same chain of layers, batch norms folded into the layer before them, 8-bit weights.
#   python3 conv.py face_recognition_sface_2021dec.onnx SameFace.mlpackage
import sys,onnx,numpy as np,coremltools as ct,coremltools.optimize.coreml as q
from onnx import numpy_helper as nh
from coremltools.converters.mil import Builder as mb
from coremltools.converters.mil.mil import types
m=onnx.load(sys.argv[1]);W={i.name:nh.to_array(i).astype(np.float32) for i in m.graph.initializer};A=lambda n:{a.name:onnx.helper.get_attribute_value(a) for a in n.attribute};N=[n for n in m.graph.node if n.op_type!='Dropout'];L=[];i=0
while i<len(N):   # [kind, weights, bias, ...]
    n=N[i];k=n.op_type
    if k=='Sub':L.append(['sub',W[n.input[1]]])
    elif k=='Mul':L.append(['mul',W[n.input[1]]])
    elif k=='PRelu':L.append(['prelu',W[n.input[1]].ravel()])
    elif k=='Flatten':L.append(['flat'])
    elif k in('Conv','Gemm'):
        w=W[n.input[1]].copy();b=(W[n.input[2]].copy() if len(n.input)>2 else np.zeros(len(w),np.float32));L.append(['conv' if k=='Conv' else 'fc',w,b,A(n)])
    elif k=='BatchNormalization':
        g,be,mu,va=[W[x] for x in n.input[1:5]];s=g/np.sqrt(va+A(n)['epsilon']);p=L[-1]
        if p[0] in('conv','fc'):p[1]=p[1]*s.reshape(-1,*[1]*(p[1].ndim-1));p[2]=(p[2]-mu)*s+be
        else:L.append(['bn',s,be-mu*s])
    else:raise SystemExit(k)
    i+=1
print([l[0] for l in L].count('conv'),'conv',[l[0] for l in L][-5:])
def build(L):
    @mb.program(input_specs=[mb.TensorSpec(shape=(1,3,112,112),dtype=types.fp32)],opset_version=ct.target.iOS16)
    def prog(face):
        x=face
        for j,l in enumerate(L):
            nm=dict(name='print') if j==len(L)-1 else {}
            if l[0]=='sub':x=mb.sub(x=x,y=float(l[1][0]))
            elif l[0]=='mul':x=mb.mul(x=x,y=float(l[1][0]))
            elif l[0]=='prelu':x=mb.prelu(x=x,alpha=l[1])
            elif l[0]=='flat':x=mb.reshape(x=x,shape=(1,-1))
            elif l[0]=='bn':x=mb.add(x=mb.mul(x=x,y=l[1].reshape(1,-1,1,1)),y=l[2].reshape(1,-1,1,1))
            elif l[0]=='conv':a=l[3];p=a['pads'];x=mb.conv(x=x,weight=l[1],bias=l[2],strides=a['strides'],pad_type='custom',pad=[p[0],p[2],p[1],p[3]],groups=a['group'])
            else:x=mb.linear(x=x,weight=l[1],bias=l[2],**nm)
        return x
    return prog
c=ct.convert(build(L),inputs=[ct.ImageType('face',shape=(1,3,112,112),scale=1,color_layout=ct.colorlayout.RGB)],minimum_deployment_target=ct.target.iOS16)
c=q.linear_quantize_weights(c,q.OptimizationConfig(global_config=q.OpLinearQuantizerConfig(mode='linear_symmetric')))
c.short_description='SFace (OpenCV Zoo, Apache-2.0): 128 numbers for a face, alike for the same person';c.license='Apache-2.0';c.save(sys.argv[2])
# the same layers in numpy/onnxruntime terms: does folding and 8 bits keep the answer?
import onnxruntime as ort
def run(L,x):
    from onnx import helper as h;I=[];G=[];cur='x'
    for j,l in enumerate(L):
        o=f'o{j}';add=lambda n,v:(I.append(nh.from_array(np.asarray(v,np.float32),n)),n)[1]
        if l[0] in('sub','mul'):G.append(h.make_node(l[0].title(),[cur,add(f'w{j}',l[1])],[o]))
        elif l[0]=='prelu':G.append(h.make_node('PRelu',[cur,add(f'w{j}',l[1].reshape(-1,1,1))],[o]))
        elif l[0]=='flat':G.append(h.make_node('Flatten',[cur],[o]))
        elif l[0]=='bn':G+=[h.make_node('Mul',[cur,add(f'w{j}',l[1].reshape(1,-1,1,1))],[o+'m']),h.make_node('Add',[o+'m',add(f'b{j}',l[2].reshape(1,-1,1,1))],[o])]
        elif l[0]=='conv':G.append(h.make_node('Conv',[cur,add(f'w{j}',l[1]),add(f'b{j}',l[2])],[o],pads=l[3]['pads'],strides=l[3]['strides'],group=l[3]['group']))
        else:G.append(h.make_node('Gemm',[cur,add(f'w{j}',l[1]),add(f'b{j}',l[2])],[o],transB=1))
        cur=o
    g=h.make_graph(G,'g',[h.make_tensor_value_info('x',1,[1,3,112,112])],[h.make_tensor_value_info(cur,1,[1,128])],I);return ort.InferenceSession(h.make_model(g,opset_imports=[h.make_opsetid('',13)],ir_version=8).SerializeToString(),providers=['CPUExecutionProvider']).run(None,{'x':x})[0].ravel()
s=ort.InferenceSession(sys.argv[1],providers=['CPUExecutionProvider']);d=next(i.name for i in s.get_inputs() if i.name not in W);cos=lambda a,b:float(a@b/np.linalg.norm(a)/np.linalg.norm(b))
def q8(w):mx=np.abs(w).reshape(len(w),-1).max(1).reshape(-1,*[1]*(w.ndim-1))/127;mx[mx==0]=1;return np.round(w/mx)*mx
Q=[[l[0],q8(l[1]),*l[2:]] if l[0] in('conv','fc') else l for l in L]
for k in range(3):
    x=(np.random.default_rng(k).random((1,3,112,112))*255).astype(np.float32);a=s.run(None,{d:x})[0].ravel();print('folded',round(cos(a,run(L,x)),5),'8-bit',round(cos(a,run(Q,x)),5))
